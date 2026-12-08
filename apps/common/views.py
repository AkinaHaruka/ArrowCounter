"""System utility endpoints (zero-config empty-DB initialization for Serverless/Vercel)."""
from io import StringIO
import logging
import secrets

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import connections
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.services import ensure_teacher_group

logger = logging.getLogger(__name__)
User = get_user_model()

# Exclude visually ambiguous characters (0/O/o/1/I/l)
_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"


def _generate_admin_password(length: int = 12) -> str:
    return "".join(secrets.choice(_PASSWORD_ALPHABET) for _ in range(length))


class SystemInitView(APIView):
    """One-click database migration & default superuser bootstrap.

    Automatically allowed ONLY when the database is empty (no users table or 0 users).
    Once initialized (database is non-empty), any subsequent request is permanently rejected (403).
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        summary="空库一键初始化（浏览器直接访问或 POST 均可）",
        description=(
            "检测到空库（尚无用户表或用户表为空）时自动执行 migrate、初始化教师权限组并创建默认超级管理员，返回账号与随机密码；"
            "初始化完成后库非空，再次调用将直接返回 403 拒绝。"
        ),
        tags=["系统运维"],
    )
    def get(self, request):
        return self._run_init()

    @extend_schema(
        summary="空库一键初始化（POST）",
        description="同 GET，仅空库时可执行一次，初始化完成后自动锁定。",
        tags=["系统运维"],
    )
    def post(self, request):
        return self._run_init()

    def _run_init(self):
        migrate_db = "unpooled" if "unpooled" in settings.DATABASES else "default"

        try:
            conn = connections[migrate_db]
            existing_tables = conn.introspection.table_names()
            user_table = User._meta.db_table

            if user_table in existing_tables and User.objects.using(migrate_db).exists():
                return Response(
                    {"detail": "数据库非空，已完成初始化，不允许重复初始化。"},
                    status=status.HTTP_403_FORBIDDEN,
                )

            stdout_buf = StringIO()
            call_command(
                "migrate",
                database=migrate_db,
                interactive=False,
                verbosity=1,
                stdout=stdout_buf,
            )

            # Re-check after migrate in case of concurrent requests
            if User.objects.using(migrate_db).exists():
                return Response(
                    {"detail": "数据库非空，已完成初始化，不允许重复初始化。"},
                    status=status.HTTP_403_FORBIDDEN,
                )

            teacher_group = ensure_teacher_group()

            admin_username = "admin"
            admin_password = _generate_admin_password(12)
            User.objects.db_manager(migrate_db).create_superuser(
                username=admin_username,
                email="",
                password=admin_password,
                role=User.Role.TEACHER,
                real_name="系统管理员",
                must_change_password=False,
            )

            return Response(
                {
                    "status": "ok",
                    "message": "数据库初始化完成，请保存下方默认超级管理员账号密码并尽快登录后台修改密码。",
                    "admin_url": "/admin/",
                    "admin_account": {
                        "username": admin_username,
                        "password": admin_password,
                    },
                    "teacher_group": teacher_group.name,
                    "migrate_database": migrate_db,
                },
                status=status.HTTP_200_OK,
            )
        except Exception as exc:
            logger.exception("System initialization failed")
            return Response(
                {"detail": f"初始化失败：{type(exc).__name__}: {exc}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
