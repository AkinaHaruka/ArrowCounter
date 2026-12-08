"""Django Admin configuration for ScoringSession & ProxyInviteToken with scorecard preview."""
from django.contrib import admin, messages
from django.utils.html import format_html, format_html_join

from .models import ProxyInviteToken, ScoringSession


@admin.register(ScoringSession)
class ScoringSessionAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "archer",
        "scorer",
        "task",
        "is_exam",
        "scoring_mode",
        "status",
        "total_score",
        "avg_score",
        "score_variance",
        "converted_grade",
        "completed_at",
    )
    list_filter = (
        "status",
        "is_exam",
        "scoring_mode",
        "archery_class",
        "task",
        "distance",
    )
    search_fields = (
        "archer__real_name",
        "archer__student_no",
        "archer__username",
        "scorer__real_name",
        "scorer__student_no",
        "task__title",
    )
    readonly_fields = (
        "scorecard_preview",
        "scorer_bound_at",
        "completed_at",
        "created_at",
        "updated_at",
    )
    date_hierarchy = "created_at"
    actions = ["action_void_sessions"]

    fieldsets = (
        (
            "场次基本信息",
            {
                "fields": (
                    "archer",
                    "scorer",
                    "archery_class",
                    "task",
                    "is_exam",
                    "scoring_mode",
                    "status",
                    ("distance", "total_ends", "arrows_per_end", "allow_x_ring"),
                )
            },
        ),
        (
            "统计与成绩结算",
            {
                "fields": (
                    ("total_arrows", "total_score", "avg_score"),
                    ("score_variance", "score_std_dev"),
                    ("ten_plus_x_count", "x_count", "miss_count"),
                    ("converted_grade", "grade_label"),
                    "scorecard_preview",
                    "ends_data",
                )
            },
        ),
        (
            "审计与异常处理",
            {
                "fields": (
                    "scorer_bound_at",
                    "completed_at",
                    "void_reason",
                    "voided_by",
                    "created_at",
                    "updated_at",
                )
            },
        ),
    )

    @admin.display(description="记分卡明细预览")
    def scorecard_preview(self, obj: ScoringSession):
        if not obj.ends_data:
            return "暂无录入数据"
        rows = []
        for end in obj.ends_data:
            end_no = end.get("end_no", "?")
            end_total = end.get("end_total", 0)
            arrows_text = "  ".join(
                f"{a.get('label', '-')}" for a in (end.get("arrows") or [])
            )
            rows.append((end_no, arrows_text, end_total))
        table_rows = format_html_join(
            "",
            "<tr><td style='padding:4px 8px;border:1px solid #ddd;'>第 {} 组</td>"
            "<td style='padding:4px 8px;border:1px solid #ddd;font-family:monospace;'>{}</td>"
            "<td style='padding:4px 8px;border:1px solid #ddd;font-weight:bold;'>{}</td></tr>",
            rows,
        )
        return format_html(
            "<table style='border-collapse:collapse;'>"
            "<thead><tr><th style='padding:4px 8px;border:1px solid #ddd;'>组次</th>"
            "<th style='padding:4px 8px;border:1px solid #ddd;'>各箭环数</th>"
            "<th style='padding:4px 8px;border:1px solid #ddd;'>组小计</th></tr></thead>"
            "<tbody>{}</tbody></table>",
            table_rows,
        )

    @admin.action(description="批量作废选中场次（用于处理考试异常数据）")
    def action_void_sessions(self, request, queryset):
        updated = queryset.exclude(status=ScoringSession.Status.VOIDED).update(
            status=ScoringSession.Status.VOIDED,
            void_reason="管理员/教师后台判定异常作废",
            voided_by=request.user,
        )
        self.message_user(request, f"已作废 {updated} 条计分记录。", level=messages.WARNING)

    def get_queryset(self, request):
        qs = super().get_queryset(request).select_related("archer", "scorer", "task", "archery_class")
        if request.user.is_superuser:
            return qs
        return qs.filter(archery_class__teacher=request.user)

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if not request.user.is_superuser:
            from apps.classes.models import ArcheryClass, ArcheryTask

            if db_field.name == "archery_class":
                kwargs["queryset"] = ArcheryClass.objects.filter(teacher=request.user)
            elif db_field.name == "task":
                kwargs["queryset"] = ArcheryTask.objects.filter(archery_class__teacher=request.user)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)


@admin.register(ProxyInviteToken)
class ProxyInviteTokenAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "token_short",
        "session",
        "created_by",
        "used_by",
        "status",
        "expires_at",
        "used_at",
    )
    list_filter = ("status", "created_at")
    search_fields = ("token", "created_by__real_name", "used_by__real_name")
    readonly_fields = ("token", "session", "created_by", "used_by", "expires_at", "used_at", "created_at")

    @admin.display(description="凭证")
    def token_short(self, obj: ProxyInviteToken) -> str:
        return f"{obj.token[:10]}..."

    def get_queryset(self, request):
        qs = super().get_queryset(request).select_related("session", "created_by", "used_by")
        if request.user.is_superuser:
            return qs
        return qs.filter(session__archery_class__teacher=request.user)
