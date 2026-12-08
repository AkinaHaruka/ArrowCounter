"""WeChat auth, JWT issuing, and teacher Admin group helpers."""
import hashlib
import logging
import uuid

import requests
from django.conf import settings
from django.contrib.auth.models import Group, Permission
from django.core.files.storage import default_storage
from django.db import transaction
from rest_framework_simplejwt.tokens import RefreshToken

from apps.common.exceptions import BusinessError

from .models import User

logger = logging.getLogger(__name__)

AVATAR_SUBDIR = "avatars"


def _detect_image_extension(header_bytes: bytes) -> str | None:
    """Detect common image formats from magic bytes without requiring Pillow."""
    if header_bytes.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if header_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if header_bytes.startswith((b"GIF87a", b"GIF89a")):
        return ".gif"
    if len(header_bytes) >= 12 and header_bytes[:4] == b"RIFF" and header_bytes[8:12] == b"WEBP":
        return ".webp"
    return None


def save_user_avatar(user: User, uploaded_file) -> str:
    """Validate and persist an uploaded avatar image; store relative media path for domain portability."""
    if not uploaded_file:
        raise BusinessError("请选择要上传的头像图片。", code="missing_avatar_file", status_code=400)

    max_bytes = getattr(settings, "MAX_AVATAR_UPLOAD_BYTES", 2 * 1024 * 1024)
    if uploaded_file.size > max_bytes:
        raise BusinessError("头像图片大小不能超过 2MB。", code="avatar_too_large", status_code=400)

    header = uploaded_file.read(16)
    uploaded_file.seek(0)
    ext = _detect_image_extension(header)
    if not ext:
        raise BusinessError(
            "仅支持 JPG、PNG、WEBP 或 GIF 格式的图片。",
            code="unsupported_avatar_format",
            status_code=400,
        )

    old_avatar_url = user.avatar_url or ""
    filename = f"{AVATAR_SUBDIR}/user_{user.id}_{uuid.uuid4().hex[:12]}{ext}"
    saved_path = default_storage.save(filename, uploaded_file)
    relative_url = default_storage.url(saved_path)

    user.avatar_url = relative_url
    user.save(update_fields=["avatar_url", "updated_at"])

    # Clean up previous locally stored avatar file if applicable
    media_prefix = f"{settings.MEDIA_URL}{AVATAR_SUBDIR}/"
    if old_avatar_url.startswith(media_prefix):
        old_rel_path = old_avatar_url[len(settings.MEDIA_URL):]
        if old_rel_path != saved_path and default_storage.exists(old_rel_path):
            try:
                default_storage.delete(old_rel_path)
            except OSError:
                logger.warning("Failed to remove previous avatar file: %s", old_rel_path)

    return relative_url

TEACHER_GROUP_NAME = "Teachers"
TEACHER_MODEL_PERMISSIONS = [
    ("classes", "archeryclass", ["view", "add", "change"]),
    ("classes", "classmembership", ["view", "add", "change", "delete"]),
    ("classes", "archerytask", ["view", "add", "change"]),
    ("scoring", "scoringsession", ["view", "change"]),
    ("scoring", "proxyinvitetoken", ["view"]),
    ("accounts", "user", ["view"]),
]


def exchange_wechat_code(code: str) -> dict:
    """Exchange wx.login code for WeChat openid (supports dev mock mode)."""
    code = (code or "").strip()
    if not code:
        raise BusinessError("缺少微信登录 code。", code="missing_wechat_code", status_code=400)

    has_real_creds = (
        bool(settings.WECHAT_APP_ID)
        and bool(settings.WECHAT_APP_SECRET)
        and settings.WECHAT_APP_ID != "your-wechat-appid"
    )

    if settings.WECHAT_MOCK_LOGIN and (code.startswith("mock_") or not has_real_creds):
        if code.startswith("mock_"):
            suffix = code[5:].strip() or "default"
            openid = f"mock_openid_{suffix[:40]}"
        else:
            digest = hashlib.sha256(code.encode("utf-8")).hexdigest()[:20]
            openid = f"mock_openid_{digest}"
        return {"openid": openid, "unionid": None}

    if not has_real_creds:
        raise BusinessError(
            "服务端尚未配置微信小程序 APP_ID 或 APP_SECRET。",
            code="wechat_not_configured",
            status_code=500,
        )

    try:
        resp = requests.get(
            "https://api.weixin.qq.com/sns/jscode2session",
            params={
                "appid": settings.WECHAT_APP_ID,
                "secret": settings.WECHAT_APP_SECRET,
                "js_code": code,
                "grant_type": "authorization_code",
            },
            timeout=8,
        )
        resp.raise_for_status()
        data = resp.json()
    except requests.RequestException as exc:
        logger.exception("WeChat jscode2session request failed: %s", exc)
        raise BusinessError("微信登录服务暂时不可用，请稍后重试。", code="wechat_api_error", status_code=502)

    if data.get("errcode"):
        logger.warning("WeChat jscode2session error: %s", data)
        raise BusinessError(
            f"微信登录校验失败：{data.get('errmsg', 'invalid code')}",
            code="wechat_auth_failed",
            status_code=401,
        )

    openid = data.get("openid")
    if not openid:
        raise BusinessError("微信未返回有效 OpenID。", code="wechat_missing_openid", status_code=502)

    return {
        "openid": openid,
        "unionid": data.get("unionid"),
    }


@transaction.atomic
def get_or_create_wechat_user(
    openid: str,
    unionid: str | None = None,
    nickname: str = "",
    avatar_url: str = "",
) -> tuple[User, bool]:
    """Find or create a User by WeChat OpenID."""
    user = User.objects.filter(openid=openid).first()
    if user:
        updated_fields = []
        if unionid and not user.unionid:
            user.unionid = unionid
            updated_fields.append("unionid")
        if nickname and not user.nickname:
            user.nickname = nickname[:64]
            updated_fields.append("nickname")
        if avatar_url and not user.avatar_url:
            user.avatar_url = avatar_url[:500]
            updated_fields.append("avatar_url")
        if updated_fields:
            user.save(update_fields=updated_fields + ["updated_at"])
        return user, False

    short_id = uuid.uuid4().hex[:10]
    user = User.objects.create(
        username=f"wx_{short_id}",
        openid=openid,
        unionid=unionid,
        role=User.Role.STUDENT,
        nickname=(nickname[:64] if nickname else f"射箭手_{short_id[:6]}"),
        avatar_url=avatar_url[:500] if avatar_url else "",
    )
    user.set_unusable_password()
    user.save(update_fields=["password"])
    return user, True


def issue_tokens_for_user(user: User) -> dict:
    """Create stateless SimpleJWT access & refresh tokens."""
    refresh = RefreshToken.for_user(user)
    refresh["role"] = user.role
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
    }


def ensure_teacher_group() -> Group:
    """Create or sync the Django Admin permission group for teachers."""
    group, _ = Group.objects.get_or_create(name=TEACHER_GROUP_NAME)
    codenames = []
    for app_label, model_name, actions in TEACHER_MODEL_PERMISSIONS:
        for action in actions:
            codenames.append((app_label, f"{action}_{model_name}"))

    perms = []
    for app_label, codename in codenames:
        perm = Permission.objects.filter(
            content_type__app_label=app_label,
            codename=codename,
        ).first()
        if perm:
            perms.append(perm)
    if perms:
        group.permissions.set(perms)
    return group


def grant_teacher_role(user: User, enable_admin_access: bool = True) -> None:
    """Grant teacher role (only triggered from Django Admin)."""
    user.role = User.Role.TEACHER
    if enable_admin_access:
        user.is_staff = True
        group = ensure_teacher_group()
        user.groups.add(group)
    user.save(update_fields=["role", "is_staff", "updated_at"])


def revoke_teacher_role(user: User) -> None:
    """Demote non-superuser back to student and revoke Admin staff access."""
    if user.is_superuser:
        return
    user.role = User.Role.STUDENT
    user.is_staff = False
    group = Group.objects.filter(name=TEACHER_GROUP_NAME).first()
    if group:
        user.groups.remove(group)
    user.save(update_fields=["role", "is_staff", "updated_at"])


@transaction.atomic
def delete_user_account(user: User) -> dict:
    """Permanently delete a user account and cascade all owned sessions/classes/tasks."""
    if user.is_superuser:
        raise BusinessError(
            "超级管理员账号不支持在小程序端注销，请在后台管理处理。",
            code="superuser_cannot_self_delete",
            status_code=403,
        )

    from apps.classes.models import ArcheryClass, ArcheryTask
    from apps.scoring.models import ScoringSession

    # 1. Release any OTHER user's in-progress proxy session where this user was the locked scorer
    ScoringSession.objects.filter(
        scorer=user,
        status=ScoringSession.Status.IN_PROGRESS,
    ).exclude(archer=user).update(
        scorer=None,
        scorer_bound_at=None,
        status=ScoringSession.Status.WAITING_SCORER,
    )

    # 2. Remove locally uploaded avatar file if present
    old_avatar_url = user.avatar_url or ""
    media_prefix = f"{settings.MEDIA_URL}{AVATAR_SUBDIR}/"
    if old_avatar_url.startswith(media_prefix):
        old_rel_path = old_avatar_url[len(settings.MEDIA_URL):]
        if default_storage.exists(old_rel_path):
            try:
                default_storage.delete(old_rel_path)
            except OSError:
                logger.warning("Failed to delete avatar on account cancellation: %s", old_rel_path)

    # 3. Collect summary counts before cascading delete
    deleted_classes = ArcheryClass.objects.filter(teacher=user).count()
    deleted_tasks = ArcheryTask.objects.filter(
        archery_class__teacher=user
    ).count()
    deleted_own_sessions = ScoringSession.objects.filter(archer=user).count()

    # 4. If user is a teacher (or owns classes/tasks), delete classes & tasks explicitly first
    ArcheryClass.objects.filter(teacher=user).delete()
    ArcheryTask.objects.filter(created_by=user).delete()

    # 5. Delete all remaining scoring sessions shot by this user, then delete user
    ScoringSession.objects.filter(archer=user).delete()
    user.delete()

    return {
        "deleted_classes": deleted_classes,
        "deleted_tasks": deleted_tasks,
        "deleted_own_sessions": deleted_own_sessions,
    }
