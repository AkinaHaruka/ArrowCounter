"""Streamlined Django Admin (Unfold) for ScoringSession with scorecard preview."""
from django.contrib import admin, messages
from django.utils.html import format_html, format_html_join
from unfold.admin import ModelAdmin

from .models import ScoringSession


@admin.register(ScoringSession)
class ScoringSessionAdmin(ModelAdmin):
    list_display = (
        "archer",
        "task",
        "scoring_mode",
        "status",
        "total_score",
        "avg_score",
        "converted_grade",
        "completed_at",
    )
    list_filter = (
        "status",
        "is_exam",
        "scoring_mode",
        "archery_class",
        "distance",
    )
    search_fields = (
        "archer__real_name",
        "archer__student_no",
        "archer__username",
        "scorer__real_name",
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
            "场次概览",
            {
                "fields": (
                    ("archer", "scorer"),
                    ("archery_class", "task"),
                    ("is_exam", "scoring_mode", "status"),
                    ("distance", "total_ends", "arrows_per_end", "allow_x_ring"),
                )
            },
        ),
        (
            "成绩与记分卡",
            {
                "fields": (
                    ("total_arrows", "total_score", "avg_score"),
                    ("score_variance", "score_std_dev"),
                    ("ten_plus_x_count", "x_count", "miss_count"),
                    ("converted_grade", "grade_label"),
                    "scorecard_preview",
                )
            },
        ),
        (
            "异常作废与原始 JSON（高级）",
            {
                "classes": ("collapse",),
                "fields": (
                    "void_reason",
                    "voided_by",
                    "ends_data",
                    "scorer_bound_at",
                    "completed_at",
                    "created_at",
                    "updated_at",
                ),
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
            "<tr><td style='padding:6px 10px;border:1px solid #e2e8f0;'>第 {} 组</td>"
            "<td style='padding:6px 10px;border:1px solid #e2e8f0;font-family:monospace;'>{}</td>"
            "<td style='padding:6px 10px;border:1px solid #e2e8f0;font-weight:bold;'>{}</td></tr>",
            rows,
        )
        return format_html(
            "<table style='border-collapse:collapse;border-radius:8px;overflow:hidden;'>"
            "<thead><tr style='background:#f8fafc;'>"
            "<th style='padding:6px 10px;border:1px solid #e2e8f0;'>组次</th>"
            "<th style='padding:6px 10px;border:1px solid #e2e8f0;'>各箭环数</th>"
            "<th style='padding:6px 10px;border:1px solid #e2e8f0;'>组小计</th>"
            "</tr></thead><tbody>{}</tbody></table>",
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

    def get_readonly_fields(self, request, obj=None):
        # Teachers must not hand-edit scores, grades, status or archer/scorer identity in Admin:
        # that would bypass all server-side scoring and anti-cheat checks. They void anomalies
        # via the action instead. Only superusers keep full edit access.
        if request.user.is_superuser:
            return super().get_readonly_fields(request, obj)
        return [f.name for f in self.model._meta.fields] + ["scorecard_preview"]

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
