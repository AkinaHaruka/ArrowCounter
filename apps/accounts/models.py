"""Custom User model supporting student_no/username + password login and mandatory first-login password change."""
from django.contrib.auth.models import AbstractUser
from django.db import models
from django.db.models import Q


class User(AbstractUser):
    class Role(models.TextChoices):
        STUDENT = "student", "学生"
        TEACHER = "teacher", "教师"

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
    must_change_password = models.BooleanField(
        "首次登录需修改密码",
        default=False,
        help_text="批量导入或教师重置密码后自动置为 True，用户修改密码后恢复为 False。",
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
        if self.student_no == "":
            self.student_no = None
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
        """Personal social display name (prefers custom nickname)."""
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
