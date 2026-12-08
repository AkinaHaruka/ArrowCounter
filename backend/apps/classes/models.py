"""Models for classes, memberships, and unified classroom/exam tasks."""
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.common.utils import generate_invite_code

from .validators import normalize_and_validate_scoring_rule


def _unique_invite_code() -> str:
    for _ in range(20):
        code = generate_invite_code(6)
        if not ArcheryClass.objects.filter(invite_code=code).exists():
            return code
    return generate_invite_code(8)


class ArcheryClass(models.Model):
    teacher = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="授课教师",
        on_delete=models.CASCADE,
        related_name="teaching_classes",
    )
    name = models.CharField("班级名称", max_length=100)
    semester = models.CharField("学期", max_length=32, blank=True, db_index=True)
    invite_code = models.CharField(
        "班级邀请码",
        max_length=12,
        unique=True,
        db_index=True,
        blank=True,
    )
    description = models.TextField("班级说明", blank=True)
    allow_join = models.BooleanField("允许新学生加入", default=True)
    is_active = models.BooleanField("是否启用", default=True, db_index=True)
    created_at = models.DateTimeField("创建时间", auto_now_add=True)
    updated_at = models.DateTimeField("更新时间", auto_now=True)

    class Meta:
        verbose_name = "射箭班级"
        verbose_name_plural = "射箭班级管理"
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        if not self.invite_code:
            self.invite_code = _unique_invite_code()
        else:
            self.invite_code = self.invite_code.strip().upper()
        super().save(*args, **kwargs)

    def regenerate_invite_code(self) -> str:
        self.invite_code = _unique_invite_code()
        self.save(update_fields=["invite_code", "updated_at"])
        return self.invite_code

    def __str__(self) -> str:
        prefix = f"[{self.semester}] " if self.semester else ""
        return f"{prefix}{self.name} ({self.invite_code})"


class ClassMembership(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "active", "在班"
        REMOVED = "removed", "已移出"

    archery_class = models.ForeignKey(
        ArcheryClass,
        verbose_name="班级",
        on_delete=models.CASCADE,
        related_name="memberships",
    )
    student = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="学生",
        on_delete=models.CASCADE,
        related_name="class_memberships",
    )
    status = models.CharField(
        "成员状态",
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    joined_at = models.DateTimeField("入班时间", auto_now_add=True)
    updated_at = models.DateTimeField("更新时间", auto_now=True)

    class Meta:
        verbose_name = "班级成员"
        verbose_name_plural = "班级成员管理"
        ordering = ["-joined_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["archery_class", "student"],
                name="uniq_class_student_membership",
            )
        ]

    def __str__(self) -> str:
        return f"{self.archery_class.name} - {self.student.display_name}"


class ArcheryTask(models.Model):
    """Unified task model abstracting both classroom practice tasks and exams."""

    class TaskType(models.TextChoices):
        PRACTICE = "practice", "课堂任务"
        EXAM = "exam", "考试任务"

    class Status(models.TextChoices):
        DRAFT = "draft", "草稿"
        PUBLISHED = "published", "已发布"
        CLOSED = "closed", "已关闭"

    archery_class = models.ForeignKey(
        ArcheryClass,
        verbose_name="所属班级",
        on_delete=models.CASCADE,
        related_name="tasks",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="发布教师",
        on_delete=models.CASCADE,
        related_name="created_tasks",
    )
    title = models.CharField("任务标题", max_length=120)
    description = models.TextField("任务说明", blank=True)
    task_type = models.CharField(
        "任务类型",
        max_length=16,
        choices=TaskType.choices,
        default=TaskType.PRACTICE,
        db_index=True,
    )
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
    allow_x_ring = models.BooleanField("启用 X 环", default=True)
    require_proxy_scorer = models.BooleanField(
        "强制他人扫码代记",
        default=False,
        help_text="考试模式下强制开启，系统自动校验记分员不能为射手本人。",
    )
    max_attempts = models.PositiveSmallIntegerField(
        "允许有效提交次数",
        default=0,
        help_text="0 表示不限制次数；考试任务建议设为 1。",
    )
    scoring_rule = models.JSONField(
        "计分与换算规则",
        default=dict,
        blank=True,
        help_text="PostgreSQL JSONField，支持 none / threshold_table / linear 模式。",
    )
    start_time = models.DateTimeField("开始时间", null=True, blank=True)
    end_time = models.DateTimeField("截止时间", null=True, blank=True)
    status = models.CharField(
        "任务状态",
        max_length=16,
        choices=Status.choices,
        default=Status.PUBLISHED,
        db_index=True,
    )
    created_at = models.DateTimeField("创建时间", auto_now_add=True)
    updated_at = models.DateTimeField("更新时间", auto_now=True)

    class Meta:
        verbose_name = "课堂任务/考试"
        verbose_name_plural = "课堂任务与考试管理"
        ordering = ["-created_at"]

    @property
    def is_exam(self) -> bool:
        return self.task_type == self.TaskType.EXAM

    @property
    def total_arrows_expected(self) -> int:
        return self.total_ends * self.arrows_per_end

    def clean(self):
        super().clean()
        if self.task_type == self.TaskType.EXAM:
            self.require_proxy_scorer = True
        if self.start_time and self.end_time and self.end_time <= self.start_time:
            raise ValidationError({"end_time": "截止时间必须晚于开始时间。"})
        self.scoring_rule = normalize_and_validate_scoring_rule(self.scoring_rule)

    def save(self, *args, **kwargs):
        if self.task_type == self.TaskType.EXAM:
            self.require_proxy_scorer = True
        self.scoring_rule = normalize_and_validate_scoring_rule(self.scoring_rule)
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"[{self.get_task_type_display()}] {self.title} ({self.archery_class.name})"
