"""Views for class management, roster batch import, password reset, tasks, rankings, and export."""
from django.conf import settings
from django.core.signing import BadSignature, SignatureExpired, TimestampSigner
from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.urls import reverse
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.models import User
from apps.accounts.services import reset_student_password
from apps.common.exceptions import BusinessError
from apps.common.permissions import IsClassTeacher, IsPasswordChanged, IsTeacher

from .models import ArcheryClass, ArcheryTask, ClassMembership
from .serializers import (
    ArcheryClassCreateUpdateSerializer,
    ArcheryClassSerializer,
    ArcheryTaskCreateUpdateSerializer,
    ArcheryTaskDetailSerializer,
    ArcheryTaskListSerializer,
    ClassMemberSerializer,
)
from .services.roster_import import (
    build_batch_reset_passwords_excel_response,
    build_initial_passwords_excel_response,
    build_roster_template_excel_response,
    import_students_into_class,
    parse_roster_input,
)

EXPORT_SIGNER_SALT = "arrow.task.excel.export"


def _user_can_access_class(user, archery_class: ArcheryClass) -> bool:
    if archery_class.teacher_id == user.id:
        return True
    return ClassMembership.objects.filter(
        archery_class=archery_class,
        student=user,
        status=ClassMembership.Status.ACTIVE,
    ).exists()


class ArcheryClassViewSet(viewsets.ModelViewSet):
    """CRUD, teacher-driven roster import, password reset, and class rankings."""

    http_method_names = ["get", "post", "put", "patch", "delete", "head", "options"]

    def get_permissions(self):
        if self.action in ("create", "import_template"):
            return [permissions.IsAuthenticated(), IsPasswordChanged(), IsTeacher()]
        if self.action in (
            "partial_update",
            "update",
            "destroy",
            "transfer",
            "import_students",
            "remove_member",
            "reset_member_password",
            "batch_remove_members",
            "batch_reset_passwords",
        ):
            return [permissions.IsAuthenticated(), IsPasswordChanged(), IsClassTeacher()]
        return [permissions.IsAuthenticated(), IsPasswordChanged()]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return ArcheryClass.objects.none()
        user = self.request.user
        base_qs = ArcheryClass.objects.select_related("teacher").annotate(
            active_member_count=Count(
                "memberships",
                filter=Q(memberships__status=ClassMembership.Status.ACTIVE),
                distinct=True,
            ),
            published_task_count=Count(
                "tasks",
                filter=~Q(tasks__status=ArcheryTask.Status.DRAFT),
                distinct=True,
            ),
        )
        base_qs = base_qs.filter(
            Q(teacher=user)
            | Q(memberships__student=user, memberships__status=ClassMembership.Status.ACTIVE)
        ).distinct()

        is_active_param = self.request.query_params.get("is_active")
        if is_active_param is not None:
            base_qs = base_qs.filter(is_active=is_active_param.lower() in ("1", "true", "yes"))
        return base_qs

    def get_serializer_class(self):
        if self.action in ("create", "partial_update", "update"):
            return ArcheryClassCreateUpdateSerializer
        return ArcheryClassSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        instance = serializer.save(teacher=request.user)
        output = ArcheryClassSerializer(instance, context={"request": request})
        return Response(output.data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        return self.partial_update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        output = ArcheryClassSerializer(instance, context={"request": request})
        return Response(output.data)

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        """Disband a class and permanently delete all class-managed tasks, memberships, and scoring records."""
        from apps.scoring.models import ScoringSession

        instance = self.get_object()
        sessions_qs = ScoringSession.objects.filter(
            Q(archery_class=instance) | Q(task__archery_class=instance)
        )
        deleted_sessions = sessions_qs.count()
        deleted_tasks = instance.tasks.count()
        removed_members = instance.memberships.count()

        sessions_qs.delete()
        instance.tasks.all().delete()
        instance.memberships.all().delete()
        instance.delete()

        return Response(
            {
                "detail": "班级已解散，所有由该班级管理的任务与成绩记录已永久删除。",
                "deleted_tasks": deleted_tasks,
                "deleted_sessions": deleted_sessions,
                "removed_members": removed_members,
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="transfer")
    @transaction.atomic
    def transfer(self, request, pk=None):
        """Transfer class ownership to another teacher (strictly verifies target role == teacher)."""
        archery_class = self.get_object()
        raw_username = str(request.data.get("teacher_username") or "").strip()
        if not raw_username:
            raise BusinessError("请输入受让教师的用户名或工号。", code="missing_teacher_username", status_code=400)

        target_user = (
            User.objects.filter(
                Q(username=raw_username) | Q(student_no=raw_username),
                is_active=True,
            )
            .first()
        )
        if not target_user:
            raise BusinessError("未找到该账号，请检查用户名是否输入正确。", code="target_user_not_found", status_code=404)

        if target_user.role != User.Role.TEACHER:
            raise BusinessError("目标账号不是教师角色（role 必须为 teacher），无法转让班级。", code="target_not_teacher", status_code=400)

        if target_user.id == archery_class.teacher_id:
            raise BusinessError("该教师已是当前班级的授课教师，无需重复转让。", code="same_teacher", status_code=400)

        archery_class.teacher = target_user
        archery_class.save(update_fields=["teacher", "updated_at"])

        return Response(
            {
                "detail": f"班级已成功转让给教师「{target_user.display_name}（{target_user.username}）」。",
                "class_id": archery_class.id,
                "new_teacher": {
                    "id": target_user.id,
                    "username": target_user.username,
                    "display_name": target_user.display_name,
                },
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=["get"], url_path="import-template")
    def import_template(self, request):
        """Download blank .xlsx roster template (学号, 姓名)."""
        return build_roster_template_excel_response()

    @action(
        detail=True,
        methods=["post"],
        url_path="import-students",
        parser_classes=[MultiPartParser, FormParser, JSONParser],
    )
    def import_students(self, request, pk=None):
        """Batch import students via .xlsx/.csv file or pasted text and return one-time initial-password .xlsx."""
        archery_class = self.get_object()
        uploaded_file = request.FILES.get("file")
        raw_text = request.data.get("text", "") if hasattr(request, "data") else ""

        rows = parse_roster_input(uploaded_file=uploaded_file, raw_text=str(raw_text or ""))
        summary = import_students_into_class(archery_class, rows)
        return build_initial_passwords_excel_response(archery_class, summary)

    @action(detail=True, methods=["get"], url_path="members")
    def members(self, request, pk=None):
        archery_class = self.get_object()
        if not _user_can_access_class(request.user, archery_class):
            raise BusinessError("无权查看该班级成员。", code="forbidden", status_code=403)

        qs = (
            ClassMembership.objects.filter(
                archery_class=archery_class,
                status=ClassMembership.Status.ACTIVE,
            )
            .select_related("student")
            .order_by("student__student_no", "joined_at")
        )
        search = request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                Q(student__real_name__icontains=search)
                | Q(student__student_no__icontains=search)
                | Q(student__nickname__icontains=search)
            )
        serializer = ClassMemberSerializer(qs, many=True, context={"request": request})
        return Response({"count": qs.count(), "results": serializer.data})

    @action(
        detail=True,
        methods=["delete"],
        url_path=r"members/(?P<student_id>\d+)",
    )
    def remove_member(self, request, pk=None, student_id=None):
        archery_class = self.get_object()
        membership = get_object_or_404(
            ClassMembership,
            archery_class=archery_class,
            student_id=student_id,
            status=ClassMembership.Status.ACTIVE,
        )
        membership.status = ClassMembership.Status.REMOVED
        membership.save(update_fields=["status", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(
        detail=True,
        methods=["post"],
        url_path=r"members/(?P<student_id>\d+)/reset-password",
    )
    def reset_member_password(self, request, pk=None, student_id=None):
        """Reset a forgotten student password to a new 8-char random password (one-time response)."""
        archery_class = self.get_object()
        membership = get_object_or_404(
            ClassMembership.objects.select_related("student"),
            archery_class=archery_class,
            student_id=student_id,
            status=ClassMembership.Status.ACTIVE,
        )
        student = membership.student
        new_password = reset_student_password(student)
        return Response(
            {
                "student_id": student.id,
                "student_no": student.student_no or student.username,
                "real_name": student.real_name or student.display_name,
                "new_password": new_password,
                "must_change_password": True,
            },
            status=status.HTTP_200_OK,
        )

    def _parse_student_ids(self, request) -> list[int]:
        raw_ids = request.data.get("student_ids") if isinstance(request.data, dict) else None
        if not isinstance(raw_ids, list) or not raw_ids:
            raise BusinessError("请至少选择一名学生。", code="empty_student_ids", status_code=400)
        ids: list[int] = []
        for item in raw_ids:
            try:
                val = int(item)
            except (TypeError, ValueError):
                raise BusinessError("学生 ID 列表格式无效。", code="invalid_student_ids", status_code=400)
            if val > 0 and val not in ids:
                ids.append(val)
        if not ids:
            raise BusinessError("请至少选择一名学生。", code="empty_student_ids", status_code=400)
        return ids

    @action(detail=True, methods=["post"], url_path="members/batch-remove")
    @transaction.atomic
    def batch_remove_members(self, request, pk=None):
        """Batch remove selected active students from this class."""
        archery_class = self.get_object()
        student_ids = self._parse_student_ids(request)

        updated = ClassMembership.objects.filter(
            archery_class=archery_class,
            student_id__in=student_ids,
            status=ClassMembership.Status.ACTIVE,
        ).update(status=ClassMembership.Status.REMOVED)

        if updated == 0:
            raise BusinessError("未找到可移出的本班活跃学生。", code="no_matching_members", status_code=404)

        return Response(
            {
                "detail": f"已将 {updated} 名学生移出本班级。",
                "removed_count": updated,
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="members/batch-reset-password")
    @transaction.atomic
    def batch_reset_passwords(self, request, pk=None):
        """Batch reset passwords for selected active students and stream a one-time .xlsx workbook."""
        archery_class = self.get_object()
        student_ids = self._parse_student_ids(request)

        memberships = list(
            ClassMembership.objects.filter(
                archery_class=archery_class,
                student_id__in=student_ids,
                status=ClassMembership.Status.ACTIVE,
            )
            .select_related("student")
            .order_by("student__student_no", "joined_at")
        )
        if not memberships:
            raise BusinessError("未找到可重置密码的本班活跃学生。", code="no_matching_members", status_code=404)

        reset_rows: list[dict] = []
        for membership in memberships:
            student = membership.student
            new_password = reset_student_password(student)
            reset_rows.append(
                {
                    "student_id": student.id,
                    "student_no": student.student_no or student.username,
                    "real_name": student.real_name or student.display_name,
                    "new_password": new_password,
                }
            )

        return build_batch_reset_passwords_excel_response(archery_class, reset_rows)

    @action(detail=True, methods=["get"], url_path="rankings")
    def rankings(self, request, pk=None):
        archery_class = self.get_object()
        if not _user_can_access_class(request.user, archery_class):
            raise BusinessError("无权查看该班级排行榜。", code="forbidden", status_code=403)
        from apps.scoring.services.rankings import build_class_rankings

        distance = request.query_params.get("distance")
        task_type = request.query_params.get("task_type")
        data = build_class_rankings(
            archery_class=archery_class,
            current_user=request.user,
            distance=int(distance) if distance and distance.isdigit() else None,
            task_type=task_type or None,
        )
        return Response(data)


class ArcheryTaskViewSet(viewsets.ModelViewSet):
    """Unified ViewSet for classroom practice tasks and exams."""

    http_method_names = ["get", "post", "put", "patch", "delete", "head", "options"]

    def get_permissions(self):
        if self.action == "export" and self.request.query_params.get("download_token"):
            return [permissions.AllowAny()]
        if self.action == "create":
            return [permissions.IsAuthenticated(), IsPasswordChanged(), IsTeacher()]
        if self.action in ("partial_update", "update", "destroy", "export", "export_link"):
            return [permissions.IsAuthenticated(), IsPasswordChanged(), IsClassTeacher()]
        return [permissions.IsAuthenticated(), IsPasswordChanged()]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return ArcheryTask.objects.none()
        user = self.request.user
        base_qs = ArcheryTask.objects.select_related("archery_class", "archery_class__teacher", "created_by")

        if self.action == "export" and self.request.query_params.get("download_token"):
            return base_qs

        base_qs = base_qs.filter(
            Q(archery_class__teacher=user)
            | (
                Q(
                    archery_class__memberships__student=user,
                    archery_class__memberships__status=ClassMembership.Status.ACTIVE,
                )
                & ~Q(status=ArcheryTask.Status.DRAFT)
            )
        ).distinct()

        class_id = self.request.query_params.get("class_id")
        if class_id and class_id.isdigit():
            base_qs = base_qs.filter(archery_class_id=int(class_id))

        task_type = self.request.query_params.get("task_type")
        if task_type in (ArcheryTask.TaskType.PRACTICE, ArcheryTask.TaskType.EXAM):
            base_qs = base_qs.filter(task_type=task_type)

        task_status = self.request.query_params.get("status")
        if task_status in (
            ArcheryTask.Status.DRAFT,
            ArcheryTask.Status.PUBLISHED,
            ArcheryTask.Status.CLOSED,
        ):
            base_qs = base_qs.filter(status=task_status)

        return base_qs

    def get_serializer_class(self):
        if self.action in ("create", "partial_update", "update"):
            return ArcheryTaskCreateUpdateSerializer
        if self.action == "retrieve":
            return ArcheryTaskDetailSerializer
        return ArcheryTaskListSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        task = serializer.save(created_by=request.user)
        output = ArcheryTaskDetailSerializer(task, context={"request": request})
        return Response(output.data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        return self.partial_update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        task = self.get_object()
        serializer = self.get_serializer(task, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        output = ArcheryTaskDetailSerializer(task, context={"request": request})
        return Response(output.data)

    def destroy(self, request, *args, **kwargs):
        """Delete a task and automatically cascade-delete all associated scoring sessions."""
        task = self.get_object()
        task.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["get"], url_path="rankings")
    def rankings(self, request, pk=None):
        task = self.get_object()
        if not _user_can_access_class(request.user, task.archery_class):
            raise BusinessError("无权查看该任务排名。", code="forbidden", status_code=403)
        from apps.scoring.services.rankings import build_task_rankings

        sort_by = request.query_params.get("sort", "total_score")
        data = build_task_rankings(task=task, current_user=request.user, sort_by=sort_by)
        return Response(data)

    @action(detail=True, methods=["post"], url_path="export-link")
    def export_link(self, request, pk=None):
        """Generate a short-lived stateless signed download link."""
        task = self.get_object()
        signer = TimestampSigner(salt=EXPORT_SIGNER_SALT)
        signed_token = signer.sign(f"{task.id}:{request.user.id}")

        from apps.scoring.services.exporter import build_export_filename

        filename = build_export_filename(task)
        export_path = reverse("task-export", kwargs={"pk": task.id})
        download_url = request.build_absolute_uri(f"{export_path}?download_token={signed_token}")
        return Response(
            {
                "download_url": download_url,
                "filename": filename,
                "expires_in": settings.EXPORT_LINK_EXPIRE_SECONDS,
            }
        )

    @action(detail=True, methods=["get"], url_path="export")
    def export(self, request, pk=None):
        """Stream .xlsx gradebook for the task (supports JWT Header or short-lived signed token)."""
        task = self.get_object()
        download_token = request.query_params.get("download_token")
        if download_token:
            signer = TimestampSigner(salt=EXPORT_SIGNER_SALT)
            try:
                raw = signer.unsign(download_token, max_age=settings.EXPORT_LINK_EXPIRE_SECONDS)
                token_task_id, token_user_id = raw.split(":")
                if int(token_task_id) != task.id:
                    raise BusinessError("下载链接与目标任务不匹配。", code="invalid_export_token", status_code=403)
                issuer = User.objects.filter(pk=int(token_user_id), is_active=True).first()
                if not issuer or not (issuer.is_superuser or task.archery_class.teacher_id == issuer.id):
                    raise BusinessError("下载链接签发者已无权导出该任务成绩。", code="invalid_export_token", status_code=403)
            except SignatureExpired:
                raise BusinessError("临时导出链接已过期，请重新生成。", code="export_token_expired", status_code=410)
            except (BadSignature, ValueError):
                raise BusinessError("临时导出链接签名无效。", code="invalid_export_token", status_code=403)

        from apps.scoring.services.exporter import build_task_excel_response

        return build_task_excel_response(task)
