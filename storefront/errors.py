"""Storefront ``/v1`` error envelope and DRF exception mapping.

Every non-2xx body must match the frontend ``ErrorEnvelopeSchema``:
``{"error": {"code", "message", "fields", "details", "requestId"}}``. This handler is attached
per view (``StorefrontAPIView.get_exception_handler``), so the rest of Bizora keeps its own format.
"""

from __future__ import annotations

import logging
import secrets
from typing import Any

from django.http import Http404
from rest_framework.exceptions import (
    APIException,
    AuthenticationFailed,
    NotAuthenticated,
    NotFound,
    PermissionDenied,
    Throttled,
    UnsupportedMediaType,
    ValidationError,
)
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger(__name__)


class StorefrontError(APIException):
    """An API error with an explicit contract code and HTTP status."""

    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        fields: dict[str, list[str]] | None = None,
        details: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message, code)
        self.status_code = status
        self.code = code
        self.message = message
        self.fields = fields
        self.details = details
        self.headers = headers


def new_request_id() -> str:
    return f"req_{secrets.token_hex(4)}"


def error_response(
    request: Any,
    status: int,
    code: str,
    message: str,
    fields: dict[str, list[str]] | None = None,
    details: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
) -> Response:
    request_id = getattr(request, "request_id", None) or new_request_id()
    return Response(
        {
            "error": {
                "code": code,
                "message": message,
                "fields": fields,
                "details": details,
                "requestId": request_id,
            }
        },
        status=status,
        headers=headers,
    )


def _string_list(value: Any) -> list[str]:
    if isinstance(value, (list, tuple)):
        return [str(item) for item in value]
    return [str(value)]


def _fields_from_detail(detail: Any) -> dict[str, list[str]]:
    if isinstance(detail, dict):
        return {str(key): _string_list(value) for key, value in detail.items()}
    return {"detail": _string_list(detail)}


_STATUS_CODES = {
    400: "VALIDATION_FAILED",
    401: "UNAUTHENTICATED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "NOT_FOUND",
    415: "UNSUPPORTED_MEDIA_TYPE",
    429: "RATE_LIMITED",
}


def api_exception_handler(exc: Exception, context: dict[str, Any]) -> Response | None:
    request = context.get("request")

    if isinstance(exc, StorefrontError):
        return error_response(
            request, exc.status_code, exc.code, exc.message, exc.fields, exc.details, exc.headers
        )
    if isinstance(exc, ValidationError):
        return error_response(
            request, 400, "VALIDATION_FAILED", "Validation failed.", _fields_from_detail(exc.detail)
        )
    if isinstance(exc, (Http404, NotFound)):
        return error_response(request, 404, "NOT_FOUND", "Resource not found.")
    if isinstance(exc, (AuthenticationFailed, NotAuthenticated)):
        return error_response(request, 401, "UNAUTHENTICATED", "Authentication required.")
    if isinstance(exc, PermissionDenied):
        return error_response(request, 403, "FORBIDDEN", "You do not have access to this resource.")
    if isinstance(exc, UnsupportedMediaType):
        return error_response(
            request, 415, "UNSUPPORTED_MEDIA_TYPE", "Requests with a body must use application/json."
        )
    if isinstance(exc, Throttled):
        wait = int(exc.wait or 1)
        return error_response(
            request,
            429,
            "RATE_LIMITED",
            f"Too many requests. Try again in {wait} seconds.",
            details={"retryAfterSeconds": wait},
            headers={"Retry-After": str(wait)},
        )

    response = drf_exception_handler(exc, context)
    if response is None:
        logger.exception("Unhandled storefront API error", exc_info=exc)
        return error_response(request, 500, "INTERNAL", "Internal server error.")

    status = response.status_code
    code = _STATUS_CODES.get(status, "INTERNAL")
    message = str(exc.detail) if isinstance(exc, APIException) else "Request failed."
    fields = _fields_from_detail(exc.detail) if isinstance(exc, APIException) and status == 400 else None
    return error_response(request, status, code, message, fields)
