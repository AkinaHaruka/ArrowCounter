"""Validators for dynamic PostgreSQL JSONField scoring_rule."""
from django.core.exceptions import ValidationError

ALLOWED_RING_LABELS = {"M", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "X"}

DEFAULT_RING_VALUES = {
    "M": 0,
    "1": 1,
    "2": 2,
    "3": 3,
    "4": 4,
    "5": 5,
    "6": 6,
    "7": 7,
    "8": 8,
    "9": 9,
    "10": 10,
    "X": 10,
}

ALLOWED_SCORING_MODES = {"none", "threshold_table", "linear"}


def normalize_and_validate_scoring_rule(rule: dict | None) -> dict:
    """Validate and normalize a task's scoring_rule JSON structure."""
    if not rule:
        return {"mode": "none"}

    if not isinstance(rule, dict):
        raise ValidationError("计分换算规则必须为 JSON 对象。")

    mode = rule.get("mode", "none")
    if mode not in ALLOWED_SCORING_MODES:
        raise ValidationError(f"不支持的换算模式 '{mode}'，可选值：{', '.join(sorted(ALLOWED_SCORING_MODES))}。")

    normalized = {"mode": mode}

    # Optional custom ring_values mapping (reserved for X=10/11 or special formats)
    if "ring_values" in rule and rule["ring_values"] is not None:
        rv = rule["ring_values"]
        if not isinstance(rv, dict):
            raise ValidationError("ring_values 必须为键值对字典。")
        clean_rv = {}
        for k, v in rv.items():
            key = str(k).upper()
            if key not in ALLOWED_RING_LABELS:
                raise ValidationError(f"ring_values 包含非法环数标签 '{k}'。")
            if not isinstance(v, (int, float)) or isinstance(v, bool) or v < 0:
                raise ValidationError(f"环数标签 '{k}' 的分值必须为非负数字。")
            clean_rv[key] = v
        normalized["ring_values"] = clean_rv

    if mode == "none":
        return normalized

    full_grade = rule.get("full_grade", 100)
    pass_grade = rule.get("pass_grade", 60)
    for field_name, val in [("full_grade", full_grade), ("pass_grade", pass_grade)]:
        if not isinstance(val, (int, float)) or isinstance(val, bool) or val < 0:
            raise ValidationError(f"{field_name} 必须为非负数字。")
    normalized["full_grade"] = full_grade
    normalized["pass_grade"] = pass_grade

    if mode == "threshold_table":
        thresholds = rule.get("thresholds")
        if not isinstance(thresholds, list) or not thresholds:
            raise ValidationError("分段对照表模式必须提供至少一条 thresholds 规则。")
        clean_thresholds = []
        for idx, item in enumerate(thresholds):
            if not isinstance(item, dict):
                raise ValidationError(f"第 {idx + 1} 条分段规则格式不正确。")
            min_ring = item.get("min_ring")
            grade = item.get("grade")
            if not isinstance(min_ring, (int, float)) or isinstance(min_ring, bool) or min_ring < 0:
                raise ValidationError(f"第 {idx + 1} 条分段规则的 min_ring 必须为非负数字。")
            if not isinstance(grade, (int, float)) or isinstance(grade, bool) or grade < 0:
                raise ValidationError(f"第 {idx + 1} 条分段规则的 grade 必须为非负数字。")
            clean_thresholds.append(
                {
                    "min_ring": min_ring,
                    "grade": grade,
                    "label": str(item.get("label", "")).strip()[:20],
                }
            )
        # Always store sorted descending by min_ring for deterministic matching
        clean_thresholds.sort(key=lambda x: x["min_ring"], reverse=True)
        normalized["thresholds"] = clean_thresholds

    elif mode == "linear":
        target_full_ring = rule.get("target_full_ring")
        if (
            not isinstance(target_full_ring, (int, float))
            or isinstance(target_full_ring, bool)
            or target_full_ring <= 0
        ):
            raise ValidationError("线性折算模式必须提供大于 0 的 target_full_ring（满分基准环数）。")
        normalized["target_full_ring"] = target_full_ring

    return normalized
