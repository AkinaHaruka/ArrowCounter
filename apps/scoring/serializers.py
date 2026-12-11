"""Serializers for ScoringSession, proxy QR tokens, and score updates."""
from django.utils import timezone
from rest_framework import serializers

from apps.accounts.serializers import UserBriefSerializer
from apps.classes.models import ArcheryTask

from .models import ProxyInviteToken, ScoringSession


class ProxyQRSerializer(serializers.ModelSerializer):
    qr_payload = serializers.CharField(read_only=True)
    expires_in = serializers.SerializerMethodField()

    class Meta:
        model = ProxyInviteToken
        fields = ["token", "qr_payload", "expires_at", "expires_in", "status"]

    def get_expires_in(self, obj: ProxyInviteToken) -> int:
        remaining = int((obj.expires_at - timezone.now()).total_seconds())
        return max(0, remaining)


class ScoringSessionCreateSerializer(serializers.Serializer):
    task_id = serializers.IntegerField(required=False, allow_null=True)
    scoring_mode = serializers.ChoiceField(
        choices=ScoringSession.ScoringMode.choices,
        required=False,
    )
    distance = serializers.IntegerField(min_value=1, max_value=200, required=False, default=18)
    total_ends = serializers.IntegerField(min_value=1, max_value=36, required=False, default=6)
    arrows_per_end = serializers.IntegerField(min_value=1, max_value=12, required=False, default=6)
    allow_x_ring = serializers.BooleanField(required=False, default=True)
    reuse_active = serializers.BooleanField(required=False, default=True)


class ScoringSessionScoresUpdateSerializer(serializers.Serializer):
    ends_data = serializers.ListField(child=serializers.DictField(), allow_empty=True)


class ScoringSessionCompleteSerializer(serializers.Serializer):
    ends_data = serializers.ListField(
        child=serializers.DictField(),
        required=False,
        allow_empty=False,
    )


class BindScorerSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=256)


class VoidSessionSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")


class SwitchScoringModeSerializer(serializers.Serializer):
    scoring_mode = serializers.ChoiceField(choices=ScoringSession.ScoringMode.choices)


class ScoringSessionListSerializer(serializers.ModelSerializer):
    archer_name = serializers.CharField(source="archer.display_name", read_only=True)
    archer_student_no = serializers.CharField(source="archer.student_no", read_only=True)
    scorer_name = serializers.SerializerMethodField()
    scorer_student_no = serializers.SerializerMethodField()
    task_title = serializers.SerializerMethodField()
    class_name = serializers.SerializerMethodField()
    scoring_mode_display = serializers.CharField(source="get_scoring_mode_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    expected_arrows = serializers.IntegerField(read_only=True)
    can_delete = serializers.SerializerMethodField()

    class Meta:
        model = ScoringSession
        fields = [
            "id",
            "task_id",
            "task_title",
            "class_name",
            "is_exam",
            "scoring_mode",
            "scoring_mode_display",
            "status",
            "status_display",
            "distance",
            "total_ends",
            "arrows_per_end",
            "expected_arrows",
            "allow_x_ring",
            "total_arrows",
            "total_score",
            "avg_score",
            "score_variance",
            "score_std_dev",
            "ten_plus_x_count",
            "x_count",
            "miss_count",
            "converted_grade",
            "grade_label",
            "archer_id",
            "archer_name",
            "archer_student_no",
            "scorer_id",
            "scorer_name",
            "scorer_student_no",
            "can_delete",
            "completed_at",
            "created_at",
        ]
        read_only_fields = fields

    def get_can_delete(self, obj: ScoringSession) -> bool:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return False
        user = request.user
        # Free practice: archer may delete their own session
        if obj.task_id is None and obj.archer_id == user.id:
            return True
        # Task-linked session: students are strictly forbidden; only class owner teacher or superuser
        if obj.task_id is not None and (
            user.is_superuser
            or (obj.archery_class_id and obj.archery_class.teacher_id == user.id)
        ):
            return True
        return False

    def get_scorer_name(self, obj: ScoringSession) -> str:
        if obj.scorer:
            return obj.scorer.display_name
        if obj.scoring_mode == ScoringSession.ScoringMode.PROXY and obj.status == ScoringSession.Status.COMPLETED:
            return "已注销记分员"
        return ""

    def get_scorer_student_no(self, obj: ScoringSession) -> str:
        return (obj.scorer.student_no or "") if obj.scorer else ""

    def get_task_title(self, obj: ScoringSession) -> str:
        return obj.task.title if obj.task else ""

    def get_class_name(self, obj: ScoringSession) -> str:
        return obj.archery_class.name if obj.archery_class else ""


class ScoringSessionDetailSerializer(ScoringSessionListSerializer):
    archer = UserBriefSerializer(read_only=True)
    scorer = UserBriefSerializer(read_only=True)
    require_proxy_scorer = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()
    can_void = serializers.SerializerMethodField()
    can_switch_to_proxy = serializers.SerializerMethodField()
    can_switch_to_self = serializers.SerializerMethodField()
    task_scoring_rule = serializers.SerializerMethodField()
    active_proxy_qr = serializers.SerializerMethodField()

    class Meta(ScoringSessionListSerializer.Meta):
        fields = ScoringSessionListSerializer.Meta.fields + [
            "archer",
            "scorer",
            "ends_data",
            "task_scoring_rule",
            "require_proxy_scorer",
            "scorer_bound_at",
            "void_reason",
            "can_edit",
            "can_void",
            "can_switch_to_proxy",
            "can_switch_to_self",
            "active_proxy_qr",
            "updated_at",
        ]
        read_only_fields = fields

    def get_require_proxy_scorer(self, obj: ScoringSession) -> bool:
        return bool(obj.is_exam or (obj.task is not None and obj.task.require_proxy_scorer))

    def get_can_edit(self, obj: ScoringSession) -> bool:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return False
        return obj.is_editable_by(request.user)

    def get_can_switch_to_proxy(self, obj: ScoringSession) -> bool:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return False
        return (
            obj.archer_id == request.user.id
            and obj.scoring_mode == ScoringSession.ScoringMode.SELF
            and obj.status == ScoringSession.Status.IN_PROGRESS
        )

    def get_can_switch_to_self(self, obj: ScoringSession) -> bool:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return False
        if self.get_require_proxy_scorer(obj):
            return False
        return (
            obj.archer_id == request.user.id
            and obj.scoring_mode == ScoringSession.ScoringMode.PROXY
            and obj.status in (ScoringSession.Status.WAITING_SCORER, ScoringSession.Status.IN_PROGRESS)
        )

    def get_can_void(self, obj: ScoringSession) -> bool:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return False
        if obj.status == ScoringSession.Status.VOIDED:
            return False
        user = request.user
        if user.is_superuser:
            return True
        if obj.archery_class_id and obj.archery_class.teacher_id == user.id:
            return True
        if obj.archer_id == user.id and not obj.is_exam and obj.status in (
            ScoringSession.Status.WAITING_SCORER,
            ScoringSession.Status.IN_PROGRESS,
        ):
            return True
        return False

    def get_task_scoring_rule(self, obj: ScoringSession) -> dict | None:
        return obj.task.scoring_rule if obj.task else None

    def get_active_proxy_qr(self, obj: ScoringSession) -> dict | None:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return None
        if obj.archer_id != request.user.id or obj.status != ScoringSession.Status.WAITING_SCORER:
            return None
        token = (
            obj.proxy_tokens.filter(
                status=ProxyInviteToken.Status.PENDING,
                expires_at__gt=timezone.now(),
            )
            .order_by("-created_at")
            .first()
        )
        if not token:
            return None
        return ProxyQRSerializer(token).data
