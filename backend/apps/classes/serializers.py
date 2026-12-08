"""Serializers for ArcheryClass, ClassMembership, and ArcheryTask."""
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from rest_framework import serializers

from apps.accounts.models import User
from apps.accounts.serializers import UserBriefSerializer

from .models import ArcheryClass, ArcheryTask, ClassMembership
from .validators import normalize_and_validate_scoring_rule


class ArcheryClassSerializer(serializers.ModelSerializer):
    teacher = UserBriefSerializer(read_only=True)
    member_count = serializers.SerializerMethodField()
    task_count = serializers.SerializerMethodField()
    is_owner = serializers.SerializerMethodField()

    class Meta:
        model = ArcheryClass
        fields = [
            "id",
            "name",
            "semester",
            "invite_code",
            "description",
            "allow_join",
            "is_active",
            "teacher",
            "member_count",
            "task_count",
            "is_owner",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "invite_code", "teacher", "created_at", "updated_at"]

    def get_member_count(self, obj: ArcheryClass) -> int:
        if hasattr(obj, "active_member_count"):
            return obj.active_member_count
        return obj.memberships.filter(status=ClassMembership.Status.ACTIVE).count()

    def get_task_count(self, obj: ArcheryClass) -> int:
        if hasattr(obj, "published_task_count"):
            return obj.published_task_count
        return obj.tasks.exclude(status=ArcheryTask.Status.DRAFT).count()

    def get_is_owner(self, obj: ArcheryClass) -> bool:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return False
        return obj.teacher_id == request.user.id or request.user.is_superuser


class ArcheryClassCreateUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ArcheryClass
        fields = ["name", "semester", "description", "allow_join", "is_active"]

    def validate_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("班级名称不能为空。")
        return cleaned


class JoinClassSerializer(serializers.Serializer):
    invite_code = serializers.CharField(max_length=12)
    real_name = serializers.CharField(max_length=50)
    student_no = serializers.CharField(max_length=32)

    def validate_invite_code(self, value: str) -> str:
        return value.strip().upper()

    def validate_real_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("请填写真实姓名。")
        return cleaned

    def validate_student_no(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("请填写学号。")
        request = self.context["request"]
        if User.objects.filter(student_no=cleaned).exclude(pk=request.user.pk).exists():
            raise serializers.ValidationError("该学号已被其他账号绑定，请联系授课教师核实。")
        return cleaned

    def validate(self, attrs):
        archery_class = ArcheryClass.objects.filter(
            invite_code=attrs["invite_code"],
            is_active=True,
        ).first()
        if not archery_class:
            raise serializers.ValidationError({"invite_code": "班级邀请码无效或班级已归档。"})
        if not archery_class.allow_join:
            raise serializers.ValidationError({"invite_code": "该班级当前已关闭新成员加入。"})
        attrs["archery_class"] = archery_class
        return attrs

    @transaction.atomic
    def save(self, **kwargs):
        user: User = self.context["request"].user
        archery_class: ArcheryClass = self.validated_data["archery_class"]

        user.real_name = self.validated_data["real_name"]
        user.student_no = self.validated_data["student_no"]
        user.save(update_fields=["real_name", "student_no", "updated_at"])

        membership, _ = ClassMembership.objects.update_or_create(
            archery_class=archery_class,
            student=user,
            defaults={"status": ClassMembership.Status.ACTIVE},
        )
        return membership


class ClassMemberSerializer(serializers.ModelSerializer):
    student_id = serializers.IntegerField(source="student.id", read_only=True)
    real_name = serializers.CharField(source="student.real_name", read_only=True)
    display_name = serializers.CharField(source="student.display_name", read_only=True)
    student_no = serializers.CharField(source="student.student_no", read_only=True)
    completed_tasks_count = serializers.SerializerMethodField()

    class Meta:
        model = ClassMembership
        fields = [
            "id",
            "student_id",
            "real_name",
            "display_name",
            "student_no",
            "status",
            "joined_at",
            "completed_tasks_count",
        ]

    def get_completed_tasks_count(self, obj: ClassMembership) -> int:
        from apps.scoring.models import ScoringSession

        return (
            ScoringSession.objects.filter(
                archer_id=obj.student_id,
                archery_class_id=obj.archery_class_id,
                task__isnull=False,
                status=ScoringSession.Status.COMPLETED,
            )
            .values("task_id")
            .distinct()
            .count()
        )


class ArcheryTaskListSerializer(serializers.ModelSerializer):
    class_id = serializers.IntegerField(source="archery_class_id", read_only=True)
    class_name = serializers.CharField(source="archery_class.name", read_only=True)
    task_type_display = serializers.CharField(source="get_task_type_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    is_exam = serializers.BooleanField(read_only=True)
    total_arrows_expected = serializers.IntegerField(read_only=True)
    completed_student_count = serializers.SerializerMethodField()
    my_best_session = serializers.SerializerMethodField()

    class Meta:
        model = ArcheryTask
        fields = [
            "id",
            "class_id",
            "class_name",
            "title",
            "description",
            "task_type",
            "task_type_display",
            "is_exam",
            "distance",
            "total_ends",
            "arrows_per_end",
            "total_arrows_expected",
            "allow_x_ring",
            "require_proxy_scorer",
            "max_attempts",
            "scoring_rule",
            "start_time",
            "end_time",
            "status",
            "status_display",
            "completed_student_count",
            "my_best_session",
            "created_at",
            "updated_at",
        ]

    def get_completed_student_count(self, obj: ArcheryTask) -> int:
        from apps.scoring.models import ScoringSession

        return (
            ScoringSession.objects.filter(
                task_id=obj.id,
                status=ScoringSession.Status.COMPLETED,
            )
            .values("archer_id")
            .distinct()
            .count()
        )

    def get_my_best_session(self, obj: ArcheryTask) -> dict | None:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return None
        from apps.scoring.models import ScoringSession

        best = (
            ScoringSession.objects.filter(
                task_id=obj.id,
                archer_id=request.user.id,
                status=ScoringSession.Status.COMPLETED,
            )
            .order_by("-total_score", "-ten_plus_x_count", "-x_count", "score_variance", "completed_at")
            .first()
        )
        if not best:
            return None
        return {
            "id": best.id,
            "total_score": best.total_score,
            "avg_score": str(best.avg_score),
            "score_variance": str(best.score_variance),
            "converted_grade": str(best.converted_grade) if best.converted_grade is not None else None,
            "grade_label": best.grade_label,
            "completed_at": best.completed_at,
        }


class ArcheryTaskDetailSerializer(ArcheryTaskListSerializer):
    created_by = UserBriefSerializer(read_only=True)
    my_attempts_count = serializers.SerializerMethodField()
    active_session_id = serializers.SerializerMethodField()
    my_sessions = serializers.SerializerMethodField()
    is_owner = serializers.SerializerMethodField()

    class Meta(ArcheryTaskListSerializer.Meta):
        fields = ArcheryTaskListSerializer.Meta.fields + [
            "created_by",
            "is_owner",
            "my_attempts_count",
            "active_session_id",
            "my_sessions",
        ]

    def get_is_owner(self, obj: ArcheryTask) -> bool:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return False
        return obj.archery_class.teacher_id == request.user.id or request.user.is_superuser

    def get_my_attempts_count(self, obj: ArcheryTask) -> int:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return 0
        from apps.scoring.models import ScoringSession

        return ScoringSession.objects.filter(
            task_id=obj.id,
            archer_id=request.user.id,
            status=ScoringSession.Status.COMPLETED,
        ).count()

    def get_active_session_id(self, obj: ArcheryTask) -> int | None:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return None
        from apps.scoring.models import ScoringSession

        active = (
            ScoringSession.objects.filter(
                task_id=obj.id,
                archer_id=request.user.id,
                status__in=[ScoringSession.Status.WAITING_SCORER, ScoringSession.Status.IN_PROGRESS],
            )
            .order_by("-created_at")
            .first()
        )
        return active.id if active else None

    def get_my_sessions(self, obj: ArcheryTask) -> list[dict]:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return []
        from apps.scoring.models import ScoringSession

        sessions = ScoringSession.objects.filter(
            task_id=obj.id,
            archer_id=request.user.id,
        ).select_related("scorer").order_by("-created_at")[:10]
        return [
            {
                "id": s.id,
                "status": s.status,
                "scoring_mode": s.scoring_mode,
                "total_score": s.total_score,
                "avg_score": str(s.avg_score),
                "score_variance": str(s.score_variance),
                "converted_grade": str(s.converted_grade) if s.converted_grade is not None else None,
                "grade_label": s.grade_label,
                "scorer_name": s.scorer.display_name if s.scorer else None,
                "completed_at": s.completed_at,
                "created_at": s.created_at,
            }
            for s in sessions
        ]


class ArcheryTaskCreateUpdateSerializer(serializers.ModelSerializer):
    class_id = serializers.PrimaryKeyRelatedField(
        queryset=ArcheryClass.objects.all(),
        source="archery_class",
        required=False,
    )

    class Meta:
        model = ArcheryTask
        fields = [
            "class_id",
            "title",
            "description",
            "task_type",
            "distance",
            "total_ends",
            "arrows_per_end",
            "allow_x_ring",
            "require_proxy_scorer",
            "max_attempts",
            "scoring_rule",
            "start_time",
            "end_time",
            "status",
        ]

    def validate_scoring_rule(self, value):
        try:
            return normalize_and_validate_scoring_rule(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages)

    def validate(self, attrs):
        request = self.context["request"]
        instance: ArcheryTask | None = self.instance

        if instance is None:
            archery_class = attrs.get("archery_class")
            if not archery_class:
                raise serializers.ValidationError({"class_id": "请选择所属班级。"})
            if not request.user.is_superuser and archery_class.teacher_id != request.user.id:
                raise serializers.ValidationError({"class_id": "只能在您本人创建的班级中发布任务。"})

            task_type = attrs.get("task_type", ArcheryTask.TaskType.PRACTICE)
            if task_type == ArcheryTask.TaskType.EXAM:
                attrs["require_proxy_scorer"] = True
                if "max_attempts" not in attrs:
                    attrs["max_attempts"] = 1
        else:
            # Prevent changing immutable spec fields after students have already started/submitted
            from apps.scoring.models import ScoringSession

            has_sessions = ScoringSession.objects.filter(
                task_id=instance.id
            ).exclude(status=ScoringSession.Status.VOIDED).exists()
            locked_fields = ("task_type", "distance", "total_ends", "arrows_per_end")
            if has_sessions:
                for field in locked_fields:
                    if field in attrs and attrs[field] != getattr(instance, field):
                        raise serializers.ValidationError(
                            {field: "该任务已有学生参与记录，不能修改核心规格参数（类型/距离/组数/箭数）。"}
                        )
            # Class cannot be moved after creation
            attrs.pop("archery_class", None)
            new_type = attrs.get("task_type", instance.task_type)
            if new_type == ArcheryTask.TaskType.EXAM:
                attrs["require_proxy_scorer"] = True

        start_time = attrs.get("start_time", instance.start_time if instance else None)
        end_time = attrs.get("end_time", instance.end_time if instance else None)
        if start_time and end_time and end_time <= start_time:
            raise serializers.ValidationError({"end_time": "截止时间必须晚于开始时间。"})

        return attrs
