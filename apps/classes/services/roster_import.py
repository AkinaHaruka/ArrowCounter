"""Roster batch import parser (.xlsx / .csv / pasted text) and initial-password Excel generator."""
import csv
from io import BytesIO, StringIO
import re
from urllib.parse import quote

from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from apps.accounts.models import User
from apps.accounts.services import generate_initial_password
from apps.common.exceptions import BusinessError

from ..models import ArcheryClass, ClassMembership

MAX_IMPORT_ROWS = 500
STUDENT_NO_HEADERS = {"学号", "学号（登录账号）", "学号/工号", "student_no", "studentno", "id", "账号"}
REAL_NAME_HEADERS = {"姓名", "真实姓名", "名字", "name", "real_name", "realname"}


def _clean_cell_str(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return ""
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return str(value).strip()
    return str(value).strip()


def _detect_header_indices(first_row: list[str]) -> tuple[int, int, bool]:
    """Return (student_no_idx, real_name_idx, is_header_row)."""
    normalized = [c.strip().lower() for c in first_row]
    sno_idx = None
    name_idx = None
    for idx, cell in enumerate(normalized):
        if cell in STUDENT_NO_HEADERS and sno_idx is None:
            sno_idx = idx
        elif cell in REAL_NAME_HEADERS and name_idx is None:
            name_idx = idx

    if sno_idx is not None and name_idx is not None:
        return sno_idx, name_idx, True
    if sno_idx is not None:
        return sno_idx, (1 if sno_idx == 0 else 0), True
    if name_idx is not None:
        return (1 if name_idx == 0 else 0), name_idx, True
    # No recognizable header row: default col 0 = student_no, col 1 = real_name
    return 0, 1, False


def _extract_rows_from_table(raw_rows: list[list[str]]) -> list[tuple[str, str]]:
    non_empty_rows = [
        [c.strip() for c in row]
        for row in raw_rows
        if any(c.strip() for c in row)
    ]
    if not non_empty_rows:
        raise BusinessError("导入内容为空，请至少提供一条学生记录（学号、姓名）。", code="empty_roster")

    sno_idx, name_idx, has_header = _detect_header_indices(non_empty_rows[0])
    data_rows = non_empty_rows[1:] if has_header else non_empty_rows
    if not data_rows:
        raise BusinessError("除表头外未检测到有效学生记录。", code="empty_roster")

    if len(data_rows) > MAX_IMPORT_ROWS:
        raise BusinessError(
            f"单次最多导入 {MAX_IMPORT_ROWS} 名学生，请分批导入。",
            code="roster_too_large",
        )

    parsed: list[tuple[str, str]] = []
    seen: set[str] = set()
    start_line = 2 if has_header else 1

    for offset, row in enumerate(data_rows):
        line_no = start_line + offset
        student_no = row[sno_idx].strip() if sno_idx < len(row) else ""
        real_name = row[name_idx].strip() if name_idx < len(row) else ""

        if not student_no and not real_name:
            continue
        if not student_no or not real_name:
            raise BusinessError(
                f"第 {line_no} 行数据不完整：需要同时包含学号和姓名。",
                code="invalid_roster_row",
            )
        if len(student_no) > 32:
            raise BusinessError(
                f"第 {line_no} 行学号 '{student_no}' 长度超过 32 字符。",
                code="invalid_student_no",
            )
        if student_no in seen:
            continue
        seen.add(student_no)
        parsed.append((student_no, real_name[:50]))

    if not parsed:
        raise BusinessError("未解析到任何有效学生记录，请检查格式。", code="empty_roster")

    return parsed


def _parse_xlsx_bytes(content: bytes) -> list[tuple[str, str]]:
    try:
        wb = load_workbook(BytesIO(content), read_only=True, data_only=True)
    except Exception:
        raise BusinessError("无法解析该 .xlsx 文件，请确认文件未损坏且为标准 Excel 格式。", code="invalid_xlsx")

    ws = wb.active
    raw_rows = [
        [_clean_cell_str(cell) for cell in row]
        for row in ws.iter_rows(values_only=True)
    ]
    wb.close()
    return _extract_rows_from_table(raw_rows)


def _decode_csv_bytes(content: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "gb18030", "gbk"):
        try:
            return content.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise BusinessError("无法识别 CSV 文件编码，请另存为 UTF-8 或 Excel (.xlsx) 后重试。", code="invalid_csv_encoding")


def _parse_csv_bytes(content: bytes) -> list[tuple[str, str]]:
    text = _decode_csv_bytes(content)
    reader = csv.reader(StringIO(text))
    raw_rows = [[cell.strip() for cell in row] for row in reader]
    return _extract_rows_from_table(raw_rows)


def _parse_pasted_text(raw_text: str) -> list[tuple[str, str]]:
    raw_rows: list[list[str]] = []
    for line in raw_text.splitlines():
        cleaned = line.strip()
        if not cleaned:
            continue
        if "\t" in cleaned:
            parts = [p.strip() for p in cleaned.split("\t")]
        elif "," in cleaned or "，" in cleaned:
            parts = [p.strip() for p in re.split(r"[,，]", cleaned)]
        else:
            parts = [p.strip() for p in re.split(r"\s+", cleaned) if p.strip()]
        raw_rows.append(parts)
    return _extract_rows_from_table(raw_rows)


def parse_roster_input(*, uploaded_file=None, raw_text: str = "") -> list[tuple[str, str]]:
    """Parse student roster rows [(student_no, real_name), ...] from .xlsx, .csv, or pasted text."""
    if uploaded_file is not None:
        filename = (getattr(uploaded_file, "name", "") or "").lower()
        content = uploaded_file.read()
        if not content:
            raise BusinessError("上传的文件为空。", code="empty_file")
        if filename.endswith(".xlsx"):
            return _parse_xlsx_bytes(content)
        if filename.endswith(".csv"):
            return _parse_csv_bytes(content)
        raise BusinessError(
            "不支持的文件格式，请上传 .xlsx 或 .csv 名单文件。",
            code="unsupported_roster_format",
        )

    if raw_text and raw_text.strip():
        return _parse_pasted_text(raw_text)

    raise BusinessError(
        "请上传 .xlsx / .csv 学生名单文件，或粘贴「学号 姓名」文本。",
        code="missing_roster_input",
    )


@transaction.atomic
def import_students_into_class(
    archery_class: ArcheryClass,
    rows: list[tuple[str, str]],
) -> dict:
    """Create new student accounts with 8-char random passwords (never stored plaintext) & enroll into class."""
    results: list[dict] = []
    created_count = 0
    existing_count = 0
    skipped_count = 0

    for student_no, real_name in rows:
        existing_user = User.objects.filter(
            Q(student_no=student_no) | Q(username=student_no)
        ).first()

        if existing_user is None:
            initial_password = generate_initial_password(8)
            user = User(
                username=student_no,
                student_no=student_no,
                real_name=real_name,
                nickname=real_name,
                role=User.Role.STUDENT,
                must_change_password=True,
            )
            user.set_password(initial_password)
            user.save()

            ClassMembership.objects.create(
                archery_class=archery_class,
                student=user,
                status=ClassMembership.Status.ACTIVE,
            )
            created_count += 1
            results.append(
                {
                    "student_no": student_no,
                    "real_name": real_name,
                    "initial_password": initial_password,
                    "status": "新建账号",
                    "note": "首次登录需强制修改密码",
                }
            )
        elif existing_user.is_teacher or existing_user.is_superuser:
            skipped_count += 1
            results.append(
                {
                    "student_no": student_no,
                    "real_name": existing_user.real_name or real_name,
                    "initial_password": "-",
                    "status": "跳过",
                    "note": "该账号为教师/管理员，未作为学生导入",
                }
            )
        else:
            # Existing student: NEVER overwrite password or must_change_password; only restore membership
            if not existing_user.real_name and real_name:
                existing_user.real_name = real_name
                existing_user.save(update_fields=["real_name", "updated_at"])

            ClassMembership.objects.update_or_create(
                archery_class=archery_class,
                student=existing_user,
                defaults={"status": ClassMembership.Status.ACTIVE},
            )
            existing_count += 1
            results.append(
                {
                    "student_no": student_no,
                    "real_name": existing_user.real_name or real_name,
                    "initial_password": "-",
                    "status": "已有账号（沿用原密码）",
                    "note": "未重置密码，已补充/恢复本班成员关系",
                }
            )

    return {
        "results": results,
        "total": len(results),
        "created": created_count,
        "existing": existing_count,
        "skipped": skipped_count,
    }


def _sanitize_filename(raw: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\r\n]+', "_", raw).strip("_")
    return cleaned[:50] or "class_roster"


def _apply_sheet_styling(ws, pwd_col_idx: int | None = None) -> None:
    header_fill = PatternFill(start_color="16324F", end_color="16324F", fill_type="solid")
    header_font = Font(name="Microsoft YaHei", bold=True, color="FFFFFF", size=11)
    pwd_font = Font(name="Consolas", bold=True, color="16324F", size=11)
    body_font = Font(name="Microsoft YaHei", size=10)
    thin_side = Side(style="thin", color="D0D7DE")
    border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)
    center = Alignment(horizontal="center", vertical="center")

    ws.freeze_panes = "A2"
    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = center
        cell.border = border

    for row in ws.iter_rows(min_row=2):
        for col_idx, cell in enumerate(row, start=1):
            cell.alignment = center
            cell.border = border
            cell.font = pwd_font if (pwd_col_idx and col_idx == pwd_col_idx) else body_font

    for col_idx, col_cells in enumerate(ws.columns, start=1):
        max_len = 0
        for cell in col_cells:
            val_str = str(cell.value or "")
            visual_len = sum(2 if ord(ch) > 127 else 1 for ch in val_str)
            max_len = max(max_len, visual_len)
        ws.column_dimensions[get_column_letter(col_idx)].width = min(max(max_len + 4, 12), 40)


def build_initial_passwords_excel_response(
    archery_class: ArcheryClass,
    import_summary: dict,
) -> HttpResponse:
    """Stream one-time initial password workbook (.xlsx) right after batch import."""
    wb = Workbook()
    ws = wb.active
    ws.title = "初始密码表"
    ws.append(["序号", "学号（登录账号）", "姓名", "初始密码", "账号状态", "备注"])

    for idx, item in enumerate(import_summary["results"], start=1):
        ws.append(
            [
                idx,
                item["student_no"],
                item["real_name"],
                item["initial_password"],
                item["status"],
                item["note"],
            ]
        )
        # Keep student_no formatted as text
        ws.cell(row=idx + 1, column=2).number_format = "@"

    _apply_sheet_styling(ws, pwd_col_idx=4)

    buffer = BytesIO()
    wb.save(buffer)
    content = buffer.getvalue()

    class_part = _sanitize_filename(archery_class.name)
    date_part = timezone.localtime(timezone.now()).strftime("%Y%m%d_%H%M")
    filename = f"{class_part}_学生初始密码_{date_part}.xlsx"
    encoded_filename = quote(filename)

    response = HttpResponse(
        content,
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    response["Content-Disposition"] = (
        f"attachment; filename=\"initial_passwords.xlsx\"; filename*=UTF-8''{encoded_filename}"
    )
    response["Content-Length"] = str(len(content))
    response["Cache-Control"] = "no-store"
    response["X-Import-Total"] = str(import_summary["total"])
    response["X-Import-Created"] = str(import_summary["created"])
    response["X-Import-Existing"] = str(import_summary["existing"])
    response["X-Import-Skipped"] = str(import_summary["skipped"])
    return response


def build_roster_template_excel_response() -> HttpResponse:
    """Stream a ready-to-fill .xlsx roster template (学号, 姓名)."""
    wb = Workbook()
    ws = wb.active
    ws.title = "学生名单模板"
    ws.append(["学号", "姓名"])
    ws.append(["20260001", "张小明"])
    ws.append(["20260002", "李华"])

    for row_idx in range(2, 50):
        ws.cell(row=row_idx, column=1).number_format = "@"

    _apply_sheet_styling(ws)

    buffer = BytesIO()
    wb.save(buffer)
    content = buffer.getvalue()

    filename = "射箭班级学生导入模板.xlsx"
    encoded_filename = quote(filename)

    response = HttpResponse(
        content,
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    response["Content-Disposition"] = (
        f"attachment; filename=\"roster_template.xlsx\"; filename*=UTF-8''{encoded_filename}"
    )
    response["Content-Length"] = str(len(content))
    response["Cache-Control"] = "no-store"
    return response


def build_batch_reset_passwords_excel_response(
    archery_class: ArcheryClass,
    reset_rows: list[dict],
) -> HttpResponse:
    """Stream one-time batch reset password workbook (.xlsx) for selected class members."""
    wb = Workbook()
    ws = wb.active
    ws.title = "重置密码表"
    ws.append(["序号", "学号（登录账号）", "姓名", "新初始密码", "说明"])

    for idx, item in enumerate(reset_rows, start=1):
        ws.append(
            [
                idx,
                item["student_no"],
                item["real_name"],
                item["new_password"],
                "已重置密码，首次登录后需强制修改",
            ]
        )
        ws.cell(row=idx + 1, column=2).number_format = "@"

    _apply_sheet_styling(ws, pwd_col_idx=4)

    buffer = BytesIO()
    wb.save(buffer)
    content = buffer.getvalue()

    class_part = _sanitize_filename(archery_class.name)
    date_part = timezone.localtime(timezone.now()).strftime("%Y%m%d_%H%M")
    filename = f"{class_part}_批量重置密码_{date_part}.xlsx"
    encoded_filename = quote(filename)

    response = HttpResponse(
        content,
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    response["Content-Disposition"] = (
        f"attachment; filename=\"reset_passwords.xlsx\"; filename*=UTF-8''{encoded_filename}"
    )
    response["Content-Length"] = str(len(content))
    response["Cache-Control"] = "no-store"
    response["X-Reset-Count"] = str(len(reset_rows))
    return response
