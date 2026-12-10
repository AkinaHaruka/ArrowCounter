"""Reusable DRF permission classes."""
from rest_framework.permissions import BasePermission


class IsPasswordChanged(BasePermission):
    """Block business APIs until a user with must_change_password=True updates their password."""

    message = "首次登录或密码重置后，请先修改密码再继续操作。"

    def has_permission(self, request, view) -> bool:
        user = request.user
        if not user or not user.is_authenticated:
            return True
        if user.is_superuser:
            return True
        return not bool(getattr(user, "must_change_password", False))


class IsTeacher(BasePermission):
    """Allow access only to users with teacher role (or superusers)."""

    message = "仅教师账号可执行此操作。"

    def has_permission(self, request, view) -> bool:
        user = request.user
        if not user or not user.is_authenticated:
            return False
        return user.is_teacher or user.is_superuser


class IsClassTeacher(BasePermission):
    """Allow access only to a teacher user who owns the target class/task."""

    message = "仅该班级的授课教师可执行此操作。"

    def has_permission(self, request, view) -> bool:
        user = request.user
        if not user or not user.is_authenticated:
            return False
        return user.is_teacher or user.is_superuser

    def has_object_permission(self, request, view, obj) -> bool:
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if not (user.is_teacher or user.is_superuser):
            return False
        if hasattr(obj, "teacher_id"):
            return obj.teacher_id == user.id
        if hasattr(obj, "archery_class") and obj.archery_class is not None:
            return obj.archery_class.teacher_id == user.id
        return False
