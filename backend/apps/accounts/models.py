"""Custom User model supporting WeChat OpenID login and Django Admin teachers."""
from django.contrib.auth.models import AbstractUser
from django.db import models
from django.db.models import Q


class User(AbstractUser):
    class Role(models.TextChoices):
        STUDENT = "student", "学生"
        TEACHER = "teacher", "教师"

    openid = models.CharField(
        "微信 OpenID",
        max_length=64,
        unique=True,
        null=True,
        blank=True,
        db_index=True,
    )
    unionid = models.CharField(
        "微信 UnionID",
        max_length=64,
        null=True,
        blank=True,
    )
    role = models.CharField(
        "角色",
        max_length=16,
        choices=Role.choices,
        default=Role.STUDENT,
        db_index=True,
    )
    real_name = models.CharField("姓名", max_length=50, blank=True)
    student_no = models.CharField(
        "学号/工号",
        max_length=32,
        null=True,
        blank=True,
        db_index=True,
    )
    nickname = models.CharField("昵称", max_length=64, blank=True)
    avatar_url = models.CharField(
        "头像地址",
        max_length=500,
        blank=True,
        help_text="支持相对路径 /media/avatars/...（自动适配当前域名）或完整图片 URL。",
    )
    created_at = models.DateTimeField("创建时间", auto_now_add=True)
    updated_at = models.DateTimeField("更新时间", auto_now=True)

    class Meta:
        verbose_name = "用户"
        verbose_name_plural = "用户管理"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["student_no"],
                condition=Q(student_no__isnull=False) & ~Q(student_no=""),
                name="uniq_non_empty_student_no",
            )
        ]

    def save(self, *args, **kwargs):
        # Normalize empty strings to None for nullable unique fields
        if self.student_no == "":
            self.student_no = None
        if self.openid == "":
            self.openid = None
        super().save(*args, **kwargs)

    @property
    def is_teacher(self) -> bool:
        return self.role == self.Role.TEACHER

    @property
    def display_name(self) -> str:
        """Official display name (prefers real_name for teacher/academic views)."""
        return self.real_name or self.nickname or self.username

    @property
    def social_name(self) -> str:
        """Personal social display name (prefers custom/WeChat nickname)."""
        return self.nickname or self.real_name or self.username

    @property
    def profile_completed(self) -> bool:
        if self.is_teacher:
            return bool(self.real_name)
        return bool(self.real_name and self.student_no)

    def __str__(self) -> str:
        role_label = self.get_role_display()
        suffix = f" ({self.student_no})" if self.student_no else ""
        return f"{self.display_name}{suffix} [{role_label}]"
