"""Streamlined Django Admin (Unfold) for ArcheryClass, ClassMembership, and ArcheryTask."""
from django.contrib import admin
from unfold.admin import ModelAdmin, TabularInline

from .models import ArcheryClass, ArcheryTask, ClassMembership


class ClassMembershipInline(TabularInline):
    model = ClassMembership
    extra = 0
    autocomplete_fields = ("student",)
    fields = ("student", "status", "joined_at")
    readonly_fields = ("joined_at",)


@admin.register(ArcheryClass)
class ArcheryClassAdmin(ModelAdmin):
    list_display = (
        "name",
        "semester",
        "teacher",
        "active_members_count",
        "is_active",
        "created_at",
    )
    list_filter = ("is_active", "semester")
    search_fields = ("name", "semester", "teacher__real_name", "teacher__username")
    readonly_fields = ("created_at", "updated_at")
    inlines = [ClassMembershipInline]

    fieldsets = (
        (
            "班级信息",
            {
                "fields": ("name", "semester", "teacher", "description", "is_active"),
            },
        ),
        (
            "时间信息",
            {
                "classes": ("collapse",),
                "fields": ("created_at", "updated_at"),
            },
        ),
    )

    @admin.display(description="在班人数")
    def active_members_count(self, obj: ArcheryClass) -> int:
        return obj.memberships.filter(status=ClassMembership.Status.ACTIVE).count()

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
class ClassMembershipAdmin(ModelAdmin):
    list_display = ("archery_class", "student", "status", "joined_at")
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

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if not request.user.is_superuser:
            if db_field.name == "archery_class":
                kwargs["queryset"] = ArcheryClass.objects.filter(teacher=request.user)
            elif db_field.name == "student":
                # Don't list teachers / superusers / staff accounts to teachers.
                kwargs["queryset"] = db_field.related_model.objects.filter(
                    role="student", is_staff=False, is_superuser=False
                )
        return super().formfield_for_foreignkey(db_field, request, **kwargs)


@admin.register(ArcheryTask)
class ArcheryTaskAdmin(ModelAdmin):
    list_display = (
        "title",
        "archery_class",
        "task_type",
        "distance",
        "total_ends",
        "arrows_per_end",
        "status",
        "created_at",
    )
    list_filter = ("task_type", "status", "archery_class")
    search_fields = ("title", "archery_class__name", "created_by__real_name")
    readonly_fields = ("created_at", "updated_at")

    fieldsets = (
        (
            "基本配置",
            {
                "fields": (
                    "archery_class",
                    "title",
                    "task_type",
                    "status",
                    "description",
                )
            },
        ),
        (
            "靶距与防作弊规格",
            {
                "fields": (
                    ("distance", "total_ends", "arrows_per_end"),
                    ("allow_x_ring", "require_proxy_scorer", "max_attempts"),
                    ("start_time", "end_time"),
                )
            },
        ),
        (
            "换算规则与记录（高级）",
            {
                "classes": ("collapse",),
                "fields": ("scoring_rule", "created_by", "created_at", "updated_at"),
            },
        ),
    )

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
