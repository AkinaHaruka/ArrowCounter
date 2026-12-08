"""Django Admin configuration for User management & teacher role grants."""
from django.contrib import admin, messages
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.db.models import Q

from .models import User
from .services import ensure_teacher_group, grant_teacher_role, revoke_teacher_role


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = (
        "id",
        "username",
        "real_name",
        "student_no",
        "role",
        "must_change_password",
        "is_staff",
        "created_at",
    )
    list_filter = ("role", "must_change_password", "is_staff", "is_active", "created_at")
    search_fields = ("username", "real_name", "student_no", "nickname")
    ordering = ("-created_at",)
    readonly_fields = ("created_at", "updated_at", "last_login", "date_joined")

    fieldsets = BaseUserAdmin.fieldsets + (
        (
            "射箭系统档案",
            {
                "fields": (
                    "role",
                    "real_name",
                    "student_no",
                    "nickname",
                    "avatar_url",
                    "must_change_password",
                    "created_at",
                    "updated_at",
                )
            },
        ),
    )

    add_fieldsets = BaseUserAdmin.add_fieldsets + (
        (
            "射箭系统档案",
            {
                "fields": (
                    "role",
                    "real_name",
                    "student_no",
                    "must_change_password",
                )
            },
        ),
    )

    actions = ["action_grant_teacher", "action_revoke_teacher"]

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        # Automatically attach teacher Admin group when a superuser creates/marks a teacher
        if request.user.is_superuser and obj.role == User.Role.TEACHER and not obj.is_superuser:
            if not obj.is_staff:
                obj.is_staff = True
                obj.save(update_fields=["is_staff"])
            group = ensure_teacher_group()
            obj.groups.add(group)

    @admin.action(description="授予教师权限（同时开通受限后台管理权限）")
    def action_grant_teacher(self, request, queryset):
        if not request.user.is_superuser:
            self.message_user(request, "仅超级管理员可授予教师权限。", level=messages.ERROR)
            return
        count = 0
        for user in queryset:
            grant_teacher_role(user, enable_admin_access=True)
            count += 1
        self.message_user(
            request,
            f"已成功为 {count} 位用户授予教师角色与后台管理权限。",
            level=messages.SUCCESS,
        )

    @admin.action(description="撤销教师权限（降级为学生并关闭后台访问）")
    def action_revoke_teacher(self, request, queryset):
        if not request.user.is_superuser:
            self.message_user(request, "仅超级管理员可撤销教师权限。", level=messages.ERROR)
            return
        count = 0
        for user in queryset.filter(is_superuser=False):
            revoke_teacher_role(user)
            count += 1
        self.message_user(request, f"已将 {count} 位用户恢复为学生角色。", level=messages.SUCCESS)

    def get_queryset(self, request):
        qs = super().get_queryset(request)
        if request.user.is_superuser:
            return qs
        return qs.filter(
            Q(pk=request.user.pk)
            | Q(class_memberships__archery_class__teacher=request.user)
        ).distinct()

    def has_change_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_delete_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_add_permission(self, request):
        return request.user.is_superuser
