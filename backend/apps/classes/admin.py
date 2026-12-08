"""Django Admin configuration for ArcheryClass, ClassMembership, and ArcheryTask."""
from django.contrib import admin, messages

from .models import ArcheryClass, ArcheryTask, ClassMembership


class ClassMembershipInline(admin.TabularInline):
    model = ClassMembership
    extra = 0
    autocomplete_fields = ("student",)
    fields = ("student", "status", "joined_at")
    readonly_fields = ("joined_at",)


@admin.register(ArcheryClass)
class ArcheryClassAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "name",
        "semester",
        "teacher",
        "invite_code",
        "active_members_count",
        "allow_join",
        "is_active",
        "created_at",
    )
    list_filter = ("is_active", "allow_join", "semester", "teacher")
    search_fields = ("name", "invite_code", "semester", "teacher__real_name", "teacher__username")
    readonly_fields = ("created_at", "updated_at")
    inlines = [ClassMembershipInline]
    actions = ["action_regenerate_invite_codes"]

    @admin.display(description="在班人数")
    def active_members_count(self, obj: ArcheryClass) -> int:
        return obj.memberships.filter(status=ClassMembership.Status.ACTIVE).count()

    @admin.action(description="批量重置选中班级的邀请码")
    def action_regenerate_invite_codes(self, request, queryset):
        count = 0
        for cls in queryset:
            cls.regenerate_invite_code()
            count += 1
        self.message_user(request, f"已为 {count} 个班级重置邀请码。", level=messages.SUCCESS)

    def get_queryset(self, request):
        qs = super().get_queryset(request).select_related("teacher")
        if request.user.is_superuser:
            return qs
        return qs.filter(teacher=request.user)

    def save_model(self, request, obj, form, change):
        if not change and not request.user.is_superuser:
            obj.teacher = request.user
        super().save_model(request, obj, form, change)

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if db_field.name == "teacher" and not request.user.is_superuser:
            kwargs["queryset"] = db_field.related_model.objects.filter(pk=request.user.pk)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)


@admin.register(ClassMembership)
class ClassMembershipAdmin(admin.ModelAdmin):
    list_display = ("id", "archery_class", "student", "status", "joined_at")
    list_filter = ("status", "archery_class")
    search_fields = (
        "archery_class__name",
        "student__real_name",
        "student__student_no",
        "student__username",
    )
    readonly_fields = ("joined_at", "updated_at")

    def get_queryset(self, request):
        qs = super().get_queryset(request).select_related("archery_class", "student")
        if request.user.is_superuser:
            return qs
        return qs.filter(archery_class__teacher=request.user)


@admin.register(ArcheryTask)
class ArcheryTaskAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "title",
        "archery_class",
        "task_type",
        "distance",
        "total_ends",
        "arrows_per_end",
        "require_proxy_scorer",
        "max_attempts",
        "status",
        "created_at",
    )
    list_filter = ("task_type", "status", "require_proxy_scorer", "archery_class")
    search_fields = ("title", "archery_class__name", "created_by__real_name")
    readonly_fields = ("created_at", "updated_at")

    def get_queryset(self, request):
        qs = super().get_queryset(request).select_related("archery_class", "created_by")
        if request.user.is_superuser:
            return qs
        return qs.filter(archery_class__teacher=request.user)

    def save_model(self, request, obj, form, change):
        if not change and not obj.created_by_id:
            obj.created_by = request.user
        super().save_model(request, obj, form, change)

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if db_field.name == "archery_class" and not request.user.is_superuser:
            kwargs["queryset"] = ArcheryClass.objects.filter(teacher=request.user)
        if db_field.name == "created_by" and not request.user.is_superuser:
            kwargs["queryset"] = db_field.related_model.objects.filter(pk=request.user.pk)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)
