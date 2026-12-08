"""Stateless in-memory Excel (.xlsx) exporter adapted for WeChat Mini Program preview & sharing."""
from io import BytesIO
import re
from urllib.parse import quote

from django.http import HttpResponse
from django.utils import timezone
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from apps.classes.models import ArcheryTask, ClassMembership

from .rankings import get_best_sessions_for_task


def _sanitize_filename(raw: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\r\n]+', "_", raw).strip("_")
    return cleaned[:60] or "archery_scores"


def build_export_filename(task: ArcheryTask) -> str:
    class_part = _sanitize_filename(task.archery_class.name)
    task_part = _sanitize_filename(task.title)
    date_part = timezone.localtime(timezone.now()).strftime("%Y%m%d")
    return f"{class_part}_{task_part}_成绩单_{date_part}.xlsx"


def _style_worksheet(ws, header_fill, header_font, border, center_align) -> None:
    ws.freeze_panes = "A2"
    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = center_align
        cell.border = border

    for row in ws.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = center_align
            cell.border = border

    for col_idx, col_cells in enumerate(ws.columns, start=1):
        max_len = 0
        for cell in col_cells:
            val_str = str(cell.value or "")
            # Approximate CJK wide character width
            visual_len = sum(2 if ord(ch) > 127 else 1 for ch in val_str)
            max_len = max(max_len, visual_len)
        ws.column_dimensions[get_column_letter(col_idx)].width = min(max(max_len + 4, 10), 36)


def generate_task_excel_bytes(task: ArcheryTask) -> bytes:
    """Build a 2-sheet Excel workbook (Summary + Per-Arrow Details) in memory."""
    wb = Workbook()
    header_fill = PatternFill(start_color="1E3A5F", end_color="1E3A5F", fill_type="solid")
    header_font = Font(name="Microsoft YaHei", bold=True, color="FFFFFF", size=11)
    thin_side = Side(style="thin", color="D0D7DE")
    border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)
    center_align = Alignment(horizontal="center", vertical="center")

    ranked_sessions = get_best_sessions_for_task(task)
    completed_archer_ids = {s.archer_id for s in ranked_sessions}

    # --- Sheet 1: Summary ---
    ws_summary = wb.active
    ws_summary.title = "成绩汇总"
    summary_headers = [
        "排名",
        "学号",
        "姓名",
        "任务名称",
        "类型",
        "距离(m)",
        "规格",
        "总环数",
        "箭均环数",
        "方差",
        "标准差",
        "10+X数",
        "X环数",
        "脱靶(M)",
        "换算成绩",
        "等级",
        "记分方式",
        "记分员",
        "记分员学号",
        "完成时间",
        "完成状态",
    ]
    ws_summary.append(summary_headers)

    spec_text = f"{task.total_ends}组×{task.arrows_per_end}箭"
    task_type_text = task.get_task_type_display()

    for idx, session in enumerate(ranked_sessions, start=1):
        completed_str = (
            timezone.localtime(session.completed_at).strftime("%Y-%m-%d %H:%M")
            if session.completed_at
            else ""
        )
        ws_summary.append(
            [
                idx,
                session.archer.student_no or "",
                session.archer.real_name or session.archer.display_name,
                task.title,
                task_type_text,
                task.distance,
                spec_text,
                session.total_score,
                float(session.avg_score),
                float(session.score_variance),
                float(session.score_std_dev),
                session.ten_plus_x_count,
                session.x_count,
                session.miss_count,
                float(session.converted_grade) if session.converted_grade is not None else "",
                session.grade_label,
                session.get_scoring_mode_display(),
                session.scorer.display_name if session.scorer else "",
                (session.scorer.student_no or "") if session.scorer else "",
                completed_str,
                "已完成",
            ]
        )

    # Append uncompleted active class members at the bottom for teacher checklist convenience
    uncompleted_members = (
        ClassMembership.objects.filter(
            archery_class_id=task.archery_class_id,
            status=ClassMembership.Status.ACTIVE,
        )
        .exclude(student_id__in=completed_archer_ids)
        .select_related("student")
        .order_by("student__student_no", "joined_at")
    )
    for m in uncompleted_members:
        ws_summary.append(
            [
                "-",
                m.student.student_no or "",
                m.student.real_name or m.student.display_name,
                task.title,
                task_type_text,
                task.distance,
                spec_text,
                "",
                "",
                "",
                "",
                "",
                "",
                "",
                "",
                "",
                "",
                "",
                "",
                "",
                "未完成",
            ]
        )

    _style_worksheet(ws_summary, header_fill, header_font, border, center_align)

    # --- Sheet 2: Per-arrow detail audit ---
    ws_detail = wb.create_sheet(title="每箭明细")
    detail_headers = ["排名", "学号", "姓名", "记分员"]
    for end_no in range(1, task.total_ends + 1):
        for arrow_no in range(1, task.arrows_per_end + 1):
            detail_headers.append(f"G{end_no}-{arrow_no}")
        detail_headers.append(f"第{end_no}组小计")
    detail_headers.append("总环数")
    ws_detail.append(detail_headers)

    for idx, session in enumerate(ranked_sessions, start=1):
        ends_map = {e.get("end_no"): e for e in (session.ends_data or []) if isinstance(e, dict)}
        row = [
            idx,
            session.archer.student_no or "",
            session.archer.real_name or session.archer.display_name,
            session.scorer.display_name if session.scorer else "",
        ]
        for end_no in range(1, task.total_ends + 1):
            end_obj = ends_map.get(end_no, {})
            arrows_map = {
                a.get("arrow_no"): a
                for a in (end_obj.get("arrows") or [])
                if isinstance(a, dict)
            }
            for arrow_no in range(1, task.arrows_per_end + 1):
                arrow = arrows_map.get(arrow_no)
                row.append(arrow.get("label", "") if arrow else "")
            row.append(end_obj.get("end_total", 0))
        row.append(session.total_score)
        ws_detail.append(row)

    _style_worksheet(ws_detail, header_fill, header_font, border, center_align)

    buffer = BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def build_task_excel_response(task: ArcheryTask) -> HttpResponse:
    """Create HTTP streaming response containing the .xlsx workbook."""
    content = generate_task_excel_bytes(task)
    filename = build_export_filename(task)
    encoded_filename = quote(filename)

    response = HttpResponse(
        content,
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    response["Content-Disposition"] = (
        f"attachment; filename=\"scores.xlsx\"; filename*=UTF-8''{encoded_filename}"
    )
    response["Content-Length"] = str(len(content))
    response["Cache-Control"] = "no-store"
    return response
