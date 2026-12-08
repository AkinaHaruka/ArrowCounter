"""Time-limited proxy scorer QR token issuance and concurrency-safe binding."""
from datetime import timedelta
from urllib.parse import parse_qs, urlparse

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.common.exceptions import BusinessError
from apps.common.utils import generate_proxy_token

from ..models import ProxyInviteToken, ScoringSession


def extract_token_from_input(raw_value: str) -> str:
    """Accept a bare token, standard query URL (?token=...), or HashRouter URL (/#/proxy?token=...)."""
    text = (raw_value or "").strip()
    if not text:
        raise BusinessError("缺少代记二维码凭证。", code="missing_proxy_token", status_code=400)
    if "token=" in text:
        parsed = urlparse(text)
        qs = parse_qs(parsed.query)
        token_list = qs.get("token")
        if token_list and token_list[0].strip():
            return token_list[0].strip()
        # HashRouter URLs carry query parameters inside fragment (e.g. /#/proxy?token=xxx)
        if parsed.fragment and "token=" in parsed.fragment:
            frag_qs = parse_qs(urlparse(parsed.fragment).query)
            frag_tokens = frag_qs.get("token")
            if frag_tokens and frag_tokens[0].strip():
                return frag_tokens[0].strip()
    return text


def _unique_token() -> str:
    for _ in range(10):
        candidate = generate_proxy_token(20)
        if not ProxyInviteToken.objects.filter(token=candidate).exists():
            return candidate
    return generate_proxy_token(24)


@transaction.atomic
def issue_proxy_token(session: ScoringSession, requester) -> ProxyInviteToken:
    """Issue a new 5-minute proxy QR token for a waiting_scorer session."""
    if session.archer_id != requester.id:
        raise BusinessError("仅射手本人可生成该场次的代记二维码。", code="forbidden", status_code=403)
    if session.scoring_mode != ScoringSession.ScoringMode.PROXY:
        raise BusinessError("仅扫码代记模式支持生成代记二维码。", code="not_proxy_mode", status_code=400)
    if session.status != ScoringSession.Status.WAITING_SCORER:
        raise BusinessError(
            "当前场次已锁定记分员或已结束，无需重新生成二维码。",
            code="session_already_bound",
            status_code=409,
        )

    # Revoke any previously pending tokens for this session
    ProxyInviteToken.objects.filter(
        session=session,
        status=ProxyInviteToken.Status.PENDING,
    ).update(status=ProxyInviteToken.Status.REVOKED)

    expires_seconds = getattr(settings, "PROXY_QR_EXPIRE_SECONDS", 300)
    token_obj = ProxyInviteToken.objects.create(
        token=_unique_token(),
        session=session,
        created_by=requester,
        expires_at=timezone.now() + timedelta(seconds=expires_seconds),
        status=ProxyInviteToken.Status.PENDING,
    )
    return token_obj


@transaction.atomic
def bind_scorer_by_token(raw_token: str, scanner_user) -> ScoringSession:
    """Lock scanner_user as the scorer of the target session with strict anti-cheat checks."""
    token_str = extract_token_from_input(raw_token)
    now = timezone.now()

    token_obj = (
        ProxyInviteToken.objects.select_for_update(of=("self",))
        .select_related("session", "session__archer", "session__task")
        .filter(token=token_str)
        .first()
    )
    if not token_obj:
        raise BusinessError("代记二维码无效，请让射手重新生成。", code="proxy_token_not_found", status_code=404)

    if token_obj.status == ProxyInviteToken.Status.REVOKED:
        raise BusinessError("该二维码已被刷新作废，请扫描最新二维码。", code="proxy_token_revoked", status_code=410)

    if token_obj.status == ProxyInviteToken.Status.USED:
        if token_obj.used_by_id == scanner_user.id:
            return token_obj.session
        raise BusinessError("该场次已被其他记分员锁定。", code="session_already_locked", status_code=409)

    if token_obj.status == ProxyInviteToken.Status.EXPIRED or token_obj.expires_at < now:
        if token_obj.status != ProxyInviteToken.Status.EXPIRED:
            token_obj.status = ProxyInviteToken.Status.EXPIRED
            token_obj.save(update_fields=["status"])
        raise BusinessError(
            "代记二维码已过期（超过 5 分钟），请让射手点击刷新二维码。",
            code="proxy_token_expired",
            status_code=410,
        )

    session = ScoringSession.objects.select_for_update().get(pk=token_obj.session_id)

    # Anti-cheat check: scorer must strictly differ from archer
    if scanner_user.id == session.archer_id:
        raise BusinessError(
            "禁止为自己扫码代记：请由其他同学或教师扫描二维码担任记分员。",
            code="self_proxy_forbidden",
            status_code=403,
        )

    if session.status != ScoringSession.Status.WAITING_SCORER:
        if session.scorer_id == scanner_user.id and session.status == ScoringSession.Status.IN_PROGRESS:
            return session
        raise BusinessError(
            "该场次当前状态无法绑定记分员（可能已锁定或已取消）。",
            code="session_not_waiting",
            status_code=409,
        )

    session.scorer = scanner_user
    session.status = ScoringSession.Status.IN_PROGRESS
    session.scorer_bound_at = now
    session.save(update_fields=["scorer", "status", "scorer_bound_at", "updated_at"])

    token_obj.status = ProxyInviteToken.Status.USED
    token_obj.used_by = scanner_user
    token_obj.used_at = now
    token_obj.save(update_fields=["status", "used_by", "used_at"])

    return session
