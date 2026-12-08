"""Account authentication, password lifecycle, avatar upload, and Admin role helpers."""
import logging
import secrets
import uuid

from django.conf import settings
from django.contrib.auth.models import Group, Permission
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework_simplejwt.tokens import RefreshToken

from apps.common.exceptions import BusinessError

from .models import User

logger = logging.getLogger(__name__)

AVATAR_SUBDIR = "avatars"

# Unambiguous random password character sets (excluding 0, O, o, 1, I, l)
_PWD_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"
_PWD_LOWER = "abcdefghijkmnpqrstuvwxyz"
_PWD_DIGITS = "23456789"
_PWD_ALL = _PWD_UPPER + _PWD_LOWER + _PWD_DIGITS

TEACHER_GROUP_NAME = "Teachers"
TEACHER_MODEL_PERMISSIONS = [
    ("classes", "archeryclass", ["view", "add", "change"]),
    ("classes", "classmembership", ["view", "add", "change", "delete"]),
    ("classes", "archerytask", ["view", "add", "change", "delete"]),
    ("scoring", "scoringsession", ["view", "change", "delete"]),
    ("scoring", "proxyinvitetoken", ["view"]),
    ("accounts", "user", ["view"]),
]


def generate_initial_password(length: int = 8) -> str:
    """Generate an unambiguous random password guaranteed to mix upper, lower, and digits."""
    length = max(8, length)
    chars = [
        secrets.choice(_PWD_UPPER),
        secrets.choice(_PWD_LOWER),
        secrets.choice(_PWD_DIGITS),
        *(secrets.choice(_PWD_ALL) for _ in range(length - 3)),
    ]
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


def authenticate_account(identifier: str, password: str) -> User:
    """Authenticate a student or teacher by username or student_no + password."""
    clean_id = (identifier or "").strip()
    if not clean_id or not password:
        raise BusinessError("请输入账号和密码。", code="missing_credentials", status_code=400)

    user = User.objects.filter(Q(username=clean_id) | Q(student_no=clean_id)).first()
    if not user or not user.check_password(password):
        raise BusinessError("账号或密码错误，请核对后重试。", code="invalid_credentials", status_code=401)
    if not user.is_active:
        raise BusinessError("该账号已被停用，请联系管理员。", code="account_inactive", status_code=403)

    user.last_login = timezone.now()
    user.save(update_fields=["last_login"])
    return user


def change_user_password(user: User, old_password: str, new_password: str) -> None:
    """Verify current password, validate and apply new password, and clear must_change_password."""
    if not user.check_password(old_password):
        raise BusinessError("原密码不正确。", code="invalid_old_password", status_code=400)
    if old_password == new_password:
        raise BusinessError("新密码不能与原密码相同。", code="same_password", status_code=400)

    try:
        validate_password(new_password, user=user)
    except DjangoValidationError as exc:
        raise BusinessError(exc.messages[0], code="weak_password", status_code=400)

    user.set_password(new_password)
    user.must_change_password = False
    user.save(update_fields=["password", "must_change_password", "updated_at"])


def reset_student_password(student: User) -> str:
    """Reset a student's password to a fresh 8-char random password and require change on login."""
    if student.is_superuser or student.is_teacher:
        raise BusinessError("仅支持为学生账号重置密码。", code="cannot_reset_staff", status_code=403)
    new_password = generate_initial_password(8)
    student.set_password(new_password)
    student.must_change_password = True
    student.save(update_fields=["password", "must_change_password", "updated_at"])
    return new_password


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

    media_prefix = f"{settings.MEDIA_URL}{AVATAR_SUBDIR}/"
    if old_avatar_url.startswith(media_prefix):
        old_rel_path = old_avatar_url[len(settings.MEDIA_URL):]
        if old_rel_path != saved_path and default_storage.exists(old_rel_path):
            try:
                default_storage.delete(old_rel_path)
            except OSError:
                logger.warning("Failed to remove previous avatar file: %s", old_rel_path)

    return relative_url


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
            "超级管理员账号不支持在前端注销，请在后台管理处理。",
            code="superuser_cannot_self_delete",
            status_code=403,
        )

    from apps.classes.models import ArcheryClass, ArcheryTask
    from apps.scoring.models import ScoringSession

    ScoringSession.objects.filter(
        scorer=user,
        status=ScoringSession.Status.IN_PROGRESS,
    ).exclude(archer=user).update(
        scorer=None,
        scorer_bound_at=None,
        status=ScoringSession.Status.WAITING_SCORER,
    )

    old_avatar_url = user.avatar_url or ""
    media_prefix = f"{settings.MEDIA_URL}{AVATAR_SUBDIR}/"
    if old_avatar_url.startswith(media_prefix):
        old_rel_path = old_avatar_url[len(settings.MEDIA_URL):]
        if default_storage.exists(old_rel_path):
            try:
                default_storage.delete(old_rel_path)
            except OSError:
                logger.warning("Failed to delete avatar on account cancellation: %s", old_rel_path)

    deleted_classes = ArcheryClass.objects.filter(teacher=user).count()
    deleted_tasks = ArcheryTask.objects.filter(archery_class__teacher=user).count()
    deleted_own_sessions = ScoringSession.objects.filter(archer=user).count()

    ArcheryClass.objects.filter(teacher=user).delete()
    ArcheryTask.objects.filter(created_by=user).delete()
    ScoringSession.objects.filter(archer=user).delete()
    user.delete()

    return {
        "deleted_classes": deleted_classes,
        "deleted_tasks": deleted_tasks,
        "deleted_own_sessions": deleted_own_sessions,
    }
