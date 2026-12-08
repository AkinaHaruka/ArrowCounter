"""Streamlined Django Admin (Unfold) for User management & teacher role grants."""
from django.contrib import admin, messages
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.auth.models import Group
from django.db.models import Q
from unfold.admin import ModelAdmin
from unfold.forms import AdminPasswordChangeForm, UserChangeForm, UserCreationForm

from .models import User
from .services import ensure_teacher_group, grant_teacher_role, revoke_teacher_role

# Hide raw Django Group table from Admin sidebar (teacher permissions are managed automatically)
if admin.site.is_registered(Group):
    admin.site.unregister(Group)


@admin.register(User)
class UserAdmin(BaseUserAdmin, ModelAdmin):
    form = UserChangeForm
    add_form = UserCreationForm
    change_password_form = AdminPasswordChangeForm

    list_display = (
        "username",
        "real_name",
        "student_no",
        "role",
        "must_change_password",
        "is_active",
        "created_at",
    )
    list_filter = ("role", "must_change_password", "is_active")
    search_fields = ("username", "real_name", "student_no", "nickname")
    ordering = ("-created_at",)
    readonly_fields = ("created_at", "updated_at", "last_login")

    # Streamlined edit form: no first_name/last_name/email/groups/user_permissions clutter
    fieldsets = (
        (
            "账号与身份（选「教师」保存后自动授予后台管理权限）",
            {
                "fields": (
                    "username",
                    "password",
                    "role",
                    "real_name",
                    "student_no",
                    "nickname",
                    "must_change_password",
                )
            },
        ),
        (
            "账号状态（高级）",
            {
                "classes": ("collapse",),
                "fields": (
                    "is_active",
                    "is_staff",
                    "is_superuser",
                    "last_login",
                    "created_at",
                    "updated_at",
                ),
            },
        ),
    )

    # Streamlined add form: create a teacher or student in one short screen
    add_fieldsets = (
        (
            "新建账号（教师直接把角色选为「教师」即可自动授权）",
            {
                "classes": ("wide",),
                "fields": (
                    "username",
                    "real_name",
                    "student_no",
                    "role",
                    "password1",
                    "password2",
                ),
            },
        ),
    )

    actions = ["action_grant_teacher", "action_revoke_teacher"]

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        if request.user.is_superuser and not obj.is_superuser:
            group = ensure_teacher_group()
            if obj.role == User.Role.TEACHER:
                if not obj.is_staff:
                    obj.is_staff = True
                    obj.save(update_fields=["is_staff"])
                obj.groups.add(group)
            else:
                if obj.is_staff:
                    obj.is_staff = False
                    obj.save(update_fields=["is_staff"])
                obj.groups.remove(group)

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
