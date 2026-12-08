"""Authoritative server-side scoring validation, statistics, and grade conversion engine."""
from decimal import Decimal, ROUND_HALF_UP
import math

from apps.classes.validators import ALLOWED_RING_LABELS, DEFAULT_RING_VALUES
from apps.common.exceptions import BusinessError


def _quantize(val: float | Decimal, pattern: str) -> Decimal:
    return Decimal(str(val)).quantize(Decimal(pattern), rounding=ROUND_HALF_UP)


def resolve_ring_values(scoring_rule: dict | None) -> dict[str, int | float]:
    """Build effective label -> numeric score mapping."""
    mapping = dict(DEFAULT_RING_VALUES)
    if scoring_rule and isinstance(scoring_rule.get("ring_values"), dict):
        for k, v in scoring_rule["ring_values"].items():
            mapping[str(k).upper()] = v
    return mapping


def evaluate_converted_grade(
    total_score: int | float,
    scoring_rule: dict | None,
) -> tuple[Decimal | None, str]:
    """Convert total ring score to exam grade & label according to task scoring_rule."""
    if not scoring_rule or not isinstance(scoring_rule, dict):
        return None, ""

    mode = scoring_rule.get("mode", "none")
    if mode == "none":
        return None, ""

    full_grade = Decimal(str(scoring_rule.get("full_grade", 100)))
    pass_grade = Decimal(str(scoring_rule.get("pass_grade", 60)))

    if mode == "threshold_table":
        thresholds = scoring_rule.get("thresholds") or []
        sorted_thresholds = sorted(thresholds, key=lambda item: item["min_ring"], reverse=True)
        for item in sorted_thresholds:
            if total_score >= item["min_ring"]:
                grade = _quantize(item["grade"], "0.01")
                label = item.get("label") or ("及格" if grade >= pass_grade else "不及格")
                return grade, label
        return Decimal("0.00"), "不及格"

    if mode == "linear":
        target_full_ring = scoring_rule.get("target_full_ring")
        if not target_full_ring or target_full_ring <= 0:
            return None, ""
        raw_grade = (Decimal(str(total_score)) / Decimal(str(target_full_ring))) * full_grade
        clamped = min(full_grade, max(Decimal("0.00"), raw_grade))
        grade = _quantize(clamped, "0.01")
        label = "及格" if grade >= pass_grade else "不及格"
        return grade, label

    return None, ""


def validate_and_calculate_session(
    raw_ends: list | None,
    *,
    total_ends: int,
    arrows_per_end: int,
    allow_x_ring: bool,
    scoring_rule: dict | None = None,
    require_complete: bool = False,
) -> dict:
    """Validate arrow labels, map to numeric scores server-side, and compute statistics."""
    if raw_ends is None:
        raw_ends = []
    if not isinstance(raw_ends, list):
        raise BusinessError("ends_data 格式错误，必须为分组数组。", code="invalid_ends_data")

    ring_values = resolve_ring_values(scoring_rule)
    allowed_labels = set(ALLOWED_RING_LABELS)
    if not allow_x_ring:
        allowed_labels.discard("X")

    seen_ends: set[int] = set()
    normalized_ends: list[dict] = []
    all_scores: list[float] = []
    ten_plus_x_count = 0
    x_count = 0
    miss_count = 0

    for end_item in raw_ends:
        if not isinstance(end_item, dict):
            raise BusinessError("每组数据必须为对象。", code="invalid_end_item")

        end_no = end_item.get("end_no")
        if not isinstance(end_no, int) or isinstance(end_no, bool) or not (1 <= end_no <= total_ends):
            raise BusinessError(
                f"组号 end_no 必须在 1 到 {total_ends} 之间。",
                code="invalid_end_no",
            )
        if end_no in seen_ends:
            raise BusinessError(f"存在重复的组号：第 {end_no} 组。", code="duplicate_end_no")
        seen_ends.add(end_no)

        raw_arrows = end_item.get("arrows", [])
        if not isinstance(raw_arrows, list):
            raise BusinessError(f"第 {end_no} 组的 arrows 必须为数组。", code="invalid_arrows")

        seen_arrows: set[int] = set()
        normalized_arrows: list[dict] = []
        end_total = 0

        for arrow_item in raw_arrows:
            if not isinstance(arrow_item, dict):
                raise BusinessError(f"第 {end_no} 组存在格式错误的箭记录。", code="invalid_arrow_item")

            arrow_no = arrow_item.get("arrow_no")
            if (
                not isinstance(arrow_no, int)
                or isinstance(arrow_no, bool)
                or not (1 <= arrow_no <= arrows_per_end)
            ):
                raise BusinessError(
                    f"第 {end_no} 组的箭号 arrow_no 必须在 1 到 {arrows_per_end} 之间。",
                    code="invalid_arrow_no",
                )
            if arrow_no in seen_arrows:
                raise BusinessError(
                    f"第 {end_no} 组存在重复箭号：第 {arrow_no} 箭。",
                    code="duplicate_arrow_no",
                )
            seen_arrows.add(arrow_no)

            raw_label = arrow_item.get("label")
            if raw_label is None or str(raw_label).strip() == "":
                # Skip unfilled slot during draft saving
                continue

            label = str(raw_label).strip().upper()
            if label == "MISS":
                label = "M"
            if label == "X" and not allow_x_ring:
                raise BusinessError("当前场次未启用 X 环录入。", code="x_ring_disabled")
            if label not in allowed_labels:
                raise BusinessError(
                    f"第 {end_no} 组第 {arrow_no} 箭环数标签 '{raw_label}' 非法。",
                    code="invalid_ring_label",
                )

            score = ring_values[label]
            is_x = label == "X"
            is_miss = label == "M"

            normalized_arrows.append(
                {
                    "arrow_no": arrow_no,
                    "label": label,
                    "score": score,
                    "is_x": is_x,
                    "is_miss": is_miss,
                }
            )
            end_total += score
            all_scores.append(float(score))
            if label in ("10", "X"):
                ten_plus_x_count += 1
            if is_x:
                x_count += 1
            if is_miss:
                miss_count += 1

        normalized_arrows.sort(key=lambda a: a["arrow_no"])
        normalized_ends.append(
            {
                "end_no": end_no,
                "end_total": end_total,
                "arrows": normalized_arrows,
            }
        )

    normalized_ends.sort(key=lambda e: e["end_no"])

    expected_arrows = total_ends * arrows_per_end
    if require_complete:
        if len(normalized_ends) != total_ends:
            raise BusinessError(
                f"尚未完成全部 {total_ends} 组录入（当前仅录入 {len(normalized_ends)} 组），无法结算。",
                code="incomplete_session",
            )
        for idx, end_obj in enumerate(normalized_ends, start=1):
            if end_obj["end_no"] != idx or len(end_obj["arrows"]) != arrows_per_end:
                raise BusinessError(
                    f"第 {idx} 组尚未录满 {arrows_per_end} 箭，无法结算。",
                    code="incomplete_end",
                )

    total_arrows = len(all_scores)
    total_score = int(sum(all_scores))

    if total_arrows > 0:
        mean_val = sum(all_scores) / total_arrows
        # Population variance: sigma^2 = (1 / N) * sum((x_i - mean)^2)
        variance_val = sum((x - mean_val) ** 2 for x in all_scores) / total_arrows
        std_dev_val = math.sqrt(variance_val)
        avg_score = _quantize(mean_val, "0.01")
        score_variance = _quantize(variance_val, "0.0001")
        score_std_dev = _quantize(std_dev_val, "0.0001")
    else:
        avg_score = Decimal("0.00")
        score_variance = Decimal("0.0000")
        score_std_dev = Decimal("0.0000")

    converted_grade, grade_label = (
        evaluate_converted_grade(total_score, scoring_rule)
        if require_complete
        else (None, "")
    )

    return {
        "ends_data": normalized_ends,
        "total_arrows": total_arrows,
        "expected_arrows": expected_arrows,
        "total_score": total_score,
        "avg_score": avg_score,
        "score_variance": score_variance,
        "score_std_dev": score_std_dev,
        "ten_plus_x_count": ten_plus_x_count,
        "x_count": x_count,
        "miss_count": miss_count,
        "converted_grade": converted_grade,
        "grade_label": grade_label,
    }
