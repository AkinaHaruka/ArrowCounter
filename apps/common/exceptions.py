"""Unified API exception formatting."""
from rest_framework.exceptions import APIException
from rest_framework.views import exception_handler


class BusinessError(APIException):
    """Structured business rule error with custom error code."""

    status_code = 400
    default_detail = "业务规则校验失败。"
    default_code = "business_error"

    def __init__(self, detail=None, code=None, status_code=None):
        if status_code is not None:
            self.status_code = status_code
        super().__init__(detail=detail, code=code)


def _extract_first_error_message(data) -> str:
    if isinstance(data, str):
        return data
    if isinstance(data, list) and data:
        return _extract_first_error_message(data[0])
    if isinstance(data, dict):
        if "detail" in data and isinstance(data["detail"], str):
            return data["detail"]
        for key, value in data.items():
            msg = _extract_first_error_message(value)
            if msg:
                return f"{key}: {msg}" if key not in ("non_field_errors", "detail") else msg
    return "请求参数有误。"


def custom_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        return None

    error_code = getattr(exc, "default_code", "error")
    if hasattr(exc, "get_codes"):
        codes = exc.get_codes()
        if isinstance(codes, str):
            error_code = codes

    original_data = response.data
    detail_message = _extract_first_error_message(original_data)

    payload = {
        "code": error_code,
        "detail": detail_message,
    }
    if isinstance(original_data, dict) and set(original_data.keys()) - {"detail", "code"}:
        payload["errors"] = original_data

    response.data = payload
    return response
