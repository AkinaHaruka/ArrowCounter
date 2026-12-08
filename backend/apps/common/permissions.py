"""Reusable DRF permission classes."""
from rest_framework.permissions import BasePermission


class IsTeacher(BasePermission):
    """Allow access only to users with teacher role (or superusers)."""

    message = "仅教师账号可执行此操作。"

    def has_permission(self, request, view) -> bool:
        user = request.user
        if not user or not user.is_authenticated:
            return False
        return user.is_teacher or user.is_superuser


class IsClassTeacher(BasePermission):
    """Allow access only to the owner teacher of the class/task (or superusers)."""

    message = "仅该班级的授课教师可执行此操作。"

    def has_object_permission(self, request, view, obj) -> bool:
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if user.is_superuser:
            return True
        if hasattr(obj, "teacher_id"):
            return obj.teacher_id == user.id
        if hasattr(obj, "archery_class") and obj.archery_class is not None:
            return obj.archery_class.teacher_id == user.id
        return False
