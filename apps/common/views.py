"""System utility endpoints (one-click database initialization for Serverless/Vercel)."""
import hmac
from io import StringIO

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management import call_command
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.services import ensure_teacher_group

User = get_user_model()


class SystemInitView(APIView):
    """One-click database migration & initial superuser bootstrap endpoint.

    Protected by `INIT_SECRET_TOKEN` environment variable. When `INIT_SECRET_TOKEN`
    is unset/empty, this endpoint returns 404 (disabled).
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        summary="一键初始化数据库与超级管理员",
        description=(
            "用于 Vercel + Neon 等无终端环境一键执行 migrate、初始化教师权限组并创建初始超级管理员。"
            "需配置环境变量 INIT_SECRET_TOKEN 并在请求头 X-Init-Token 或请求体 token 中传入；"
            "初始化完成后建议删除 INIT_SECRET_TOKEN 环境变量以关闭此接口。"
        ),
        tags=["系统运维"],
    )
    def post(self, request):
        expected_token = getattr(settings, "INIT_SECRET_TOKEN", "")
        if not expected_token:
            return Response(
                {"detail": "初始化接口未启用（请先在环境变量中配置 INIT_SECRET_TOKEN）。"},
                status=status.HTTP_404_NOT_FOUND,
            )

        provided_token = (
            request.headers.get("X-Init-Token")
            or (request.data.get("token") if isinstance(request.data, dict) else "")
            or ""
        ).strip()

        if not provided_token or not hmac.compare_digest(provided_token, expected_token):
            return Response(
                {"detail": "初始化密钥（X-Init-Token / token）无效。"},
                status=status.HTTP_403_FORBIDDEN,
            )

        # Prefer Neon unpooled connection for DDL migrations if configured
        migrate_db = "unpooled" if "unpooled" in settings.DATABASES else "default"
        stdout_buf = StringIO()
        call_command(
            "migrate",
            database=migrate_db,
            interactive=False,
            verbosity=1,
            stdout=stdout_buf,
        )

        # Ensure restricted teacher permission group exists
        teacher_group = ensure_teacher_group()

        # Idempotent superuser bootstrap (request body overrides env vars)
        body = request.data if isinstance(request.data, dict) else {}
        admin_username = (
            str(body.get("admin_username") or getattr(settings, "INIT_ADMIN_USERNAME", "")).strip()
        )
        admin_password = (
            str(body.get("admin_password") or getattr(settings, "INIT_ADMIN_PASSWORD", "")).strip()
        )
        admin_email = (
            str(body.get("admin_email") or getattr(settings, "INIT_ADMIN_EMAIL", "")).strip()
        )
        admin_real_name = str(body.get("admin_real_name") or "系统管理员").strip()

        superuser_status = "skipped"
        created_username = None
        if admin_username and admin_password:
            if (
                User.objects.filter(is_superuser=True).exists()
                or User.objects.filter(username=admin_username).exists()
            ):
                superuser_status = "already_exists"
            else:
                User.objects.create_superuser(
                    username=admin_username,
                    email=admin_email,
                    password=admin_password,
                    role=User.Role.TEACHER,
                    real_name=admin_real_name,
                    must_change_password=False,
                )
                superuser_status = "created"
                created_username = admin_username

        return Response(
            {
                "status": "ok",
                "migrate_database": migrate_db,
                "migrations_output": stdout_buf.getvalue().strip(),
                "teacher_group": teacher_group.name,
                "superuser": superuser_status,
                "admin_username": created_username,
                "tip": "初始化完成后建议在 Vercel 环境变量中删除 INIT_SECRET_TOKEN 以关闭此接口。",
            },
            status=status.HTTP_200_OK,
        )
