"""Models for ScoringSession and time-limited ProxyInviteToken."""
from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import F, Q

from apps.classes.models import ArcheryClass, ArcheryTask


class ScoringSession(models.Model):
    class ScoringMode(models.TextChoices):
        SELF = "self", "自记"
        PROXY = "proxy", "扫码代记"

    class Status(models.TextChoices):
        WAITING_SCORER = "waiting_scorer", "待扫码锁定"
        IN_PROGRESS = "in_progress", "记分中"
        COMPLETED = "completed", "已完成"
        VOIDED = "voided", "已作废"

    archer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="射手",
        on_delete=models.CASCADE,
        related_name="archer_sessions",
    )
    scorer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="记分员",
        on_delete=models.SET_NULL,
        related_name="scorer_sessions",
        null=True,
        blank=True,
    )
    task = models.ForeignKey(
        ArcheryTask,
        verbose_name="关联任务/考试",
        on_delete=models.CASCADE,
        related_name="sessions",
        null=True,
        blank=True,
    )
    archery_class = models.ForeignKey(
        ArcheryClass,
        verbose_name="所属班级",
        on_delete=models.CASCADE,
        related_name="sessions",
        null=True,
        blank=True,
    )
    is_exam = models.BooleanField("考试模式", default=False, db_index=True)
    scoring_mode = models.CharField(
        "记分模式",
        max_length=16,
        choices=ScoringMode.choices,
        default=ScoringMode.SELF,
    )
    status = models.CharField(
        "场次状态",
        max_length=20,
        choices=Status.choices,
        default=Status.IN_PROGRESS,
        db_index=True,
    )

    # Snapshot of round configuration
    distance = models.PositiveSmallIntegerField(
        "距离（米）",
        default=18,
        validators=[MinValueValidator(1), MaxValueValidator(200)],
    )
    total_ends = models.PositiveSmallIntegerField(
        "组数",
        default=6,
        validators=[MinValueValidator(1), MaxValueValidator(36)],
    )
    arrows_per_end = models.PositiveSmallIntegerField(
        "每组箭数",
        default=6,
        validators=[MinValueValidator(1), MaxValueValidator(12)],
    )
    allow_x_ring = models.BooleanField("允许 X 环", default=True)

    # Detailed end-by-end arrow records in PostgreSQL JSONB
    ends_data = models.JSONField(
        "每组每箭明细",
        default=list,
        blank=True,
        help_text="JSON 数组，每箭区分显示标签 label 与实际分值 score。",
    )

    # Persisted settlement statistics
    total_arrows = models.PositiveSmallIntegerField("已录总箭数", default=0)
    total_score = models.PositiveIntegerField("总环数", default=0, db_index=True)
    avg_score = models.DecimalField("箭均环数", max_digits=5, decimal_places=2, default=Decimal("0.00"))
    score_variance = models.DecimalField(
        "单箭环数方差",
        max_digits=8,
        decimal_places=4,
        default=Decimal("0.0000"),
    )
    score_std_dev = models.DecimalField(
        "单箭环数标准差",
        max_digits=6,
        decimal_places=4,
        default=Decimal("0.0000"),
    )
    ten_plus_x_count = models.PositiveSmallIntegerField("10+X 环数", default=0)
    x_count = models.PositiveSmallIntegerField("X 环数", default=0)
    miss_count = models.PositiveSmallIntegerField("脱靶(M)数", default=0)
    converted_grade = models.DecimalField(
        "换算成绩",
        max_digits=5,
        decimal_places=2,
        null=True,
        blank=True,
    )
    grade_label = models.CharField("成绩等级", max_length=20, blank=True)

    # Audit timestamps & anomaly handling
    scorer_bound_at = models.DateTimeField("记分员锁定时间", null=True, blank=True)
    completed_at = models.DateTimeField("完成结算时间", null=True, blank=True, db_index=True)
    void_reason = models.CharField("作废原因", max_length=200, blank=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="作废操作人",
        on_delete=models.SET_NULL,
        related_name="voided_sessions",
        null=True,
        blank=True,
    )
    created_at = models.DateTimeField("创建时间", auto_now_add=True)
    updated_at = models.DateTimeField("更新时间", auto_now=True)

    class Meta:
        verbose_name = "射箭计分场次"
        verbose_name_plural = "射箭计分记录"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["task", "status", "archer"]),
            models.Index(fields=["archer", "status", "completed_at"]),
            models.Index(fields=["scorer", "status"]),
            models.Index(fields=["archery_class", "status"]),
        ]
        constraints = [
            # DB-level anti-cheat #1: exam session cannot use self scoring mode
            models.CheckConstraint(
                condition=~Q(is_exam=True, scoring_mode="self"),
                name="chk_exam_requires_proxy_mode",
            ),
            # DB-level anti-cheat #2: in exam mode, scorer must strictly differ from archer
            models.CheckConstraint(
                condition=Q(is_exam=False) | Q(scorer__isnull=True) | ~Q(scorer=F("archer")),
                name="chk_exam_scorer_ne_archer",
            ),
        ]

    @property
    def expected_arrows(self) -> int:
        return self.total_ends * self.arrows_per_end

    def is_editable_by(self, user) -> bool:
        """Check whether the given user is allowed to write arrow scores or complete this session."""
        if not user or not user.is_authenticated:
            return False
        if self.status != self.Status.IN_PROGRESS:
            return False
        if self.scoring_mode == self.ScoringMode.SELF:
            if self.is_exam or (self.task and self.task.require_proxy_scorer):
                return False
            return user.id == self.archer_id
        # Proxy mode: only the locked scorer (and strictly not the archer) may record
        if self.scorer_id is None or self.scorer_id == self.archer_id:
            return False
        return user.id == self.scorer_id

    def clean(self):
        super().clean()
        if self.task_id:
            self.archery_class_id = self.task.archery_class_id
            self.is_exam = self.task.is_exam
        if self.is_exam:
            if self.scoring_mode != self.ScoringMode.PROXY:
                raise ValidationError("考试模式强制要求他人扫码代记，禁止自记。")
            if self.scorer_id and self.scorer_id == self.archer_id:
                raise ValidationError("考试模式下记分员不能与射手为同一人。")

    def __str__(self) -> str:
        task_part = f" [{self.task.title}]" if self.task_id else " [自由练习]"
        return f"#{self.id} {self.archer.display_name}{task_part} - {self.total_score}环 ({self.get_status_display()})"


class ProxyInviteToken(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "待扫码"
        USED = "used", "已绑定"
        EXPIRED = "expired", "已过期"
        REVOKED = "revoked", "已失效"

    token = models.CharField("代记凭证", max_length=32, unique=True, db_index=True)
    session = models.ForeignKey(
        ScoringSession,
        verbose_name="关联场次",
        on_delete=models.CASCADE,
        related_name="proxy_tokens",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="发起射手",
        on_delete=models.CASCADE,
        related_name="created_proxy_tokens",
    )
    expires_at = models.DateTimeField("过期时间", db_index=True)
    status = models.CharField(
        "凭证状态",
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    used_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="扫码记分员",
        on_delete=models.SET_NULL,
        related_name="used_proxy_tokens",
        null=True,
        blank=True,
    )
    used_at = models.DateTimeField("扫码绑定时间", null=True, blank=True)
    created_at = models.DateTimeField("创建时间", auto_now_add=True)

    class Meta:
        verbose_name = "代记临时二维码凭证"
        verbose_name_plural = "代记二维码日志"
        ordering = ["-created_at"]

    @property
    def qr_payload(self) -> str:
        return f"dhuarrow://proxy?token={self.token}"

    def __str__(self) -> str:
        return f"Token({self.token[:8]}...) -> Session #{self.session_id} [{self.get_status_display()}]"
