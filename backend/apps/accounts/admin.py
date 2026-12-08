"""Django Admin configuration for User management & manual teacher grants."""
from django.contrib import admin, messages
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.db.models import Q

from .models import User
from .services import grant_teacher_role, revoke_teacher_role


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = (
        "id",
        "username",
        "real_name",
        "student_no",
        "role",
        "is_staff",
        "openid_short",
        "created_at",
    )
    list_filter = ("role", "is_staff", "is_active", "created_at")
    search_fields = ("username", "real_name", "student_no", "nickname", "openid")
    ordering = ("-created_at",)
    readonly_fields = ("openid", "unionid", "created_at", "updated_at", "last_login", "date_joined")

    fieldsets = BaseUserAdmin.fieldsets + (
        (
            "射箭系统与微信档案",
            {
                "fields": (
                    "role",
                    "real_name",
                    "student_no",
                    "nickname",
                    "avatar_url",
                    "openid",
                    "unionid",
                    "created_at",
                    "updated_at",
                )
            },
        ),
    )

    actions = ["action_grant_teacher", "action_revoke_teacher"]

    @admin.display(description="OpenID")
    def openid_short(self, obj: User) -> str:
        if not obj.openid:
            return "-"
        return f"{obj.openid[:10]}..." if len(obj.openid) > 12 else obj.openid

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
        # Staff teachers can only view themselves and students enrolled in their own classes
        return qs.filter(
            Q(pk=request.user.pk)
            | Q(class_memberships__archery_class__teacher=request.user)
        ).distinct()

    def has_change_permission(self, request, obj=None):
        if request.user.is_superuser:
            return True
        return False

    def has_delete_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_add_permission(self, request):
        return request.user.is_superuser
