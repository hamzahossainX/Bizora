"""Shared base view for every public storefront endpoint."""

from __future__ import annotations

from typing import Any

from django.conf import settings
from rest_framework.parsers import JSONParser
from rest_framework.permissions import AllowAny
from rest_framework.renderers import JSONRenderer
from rest_framework.views import APIView

from storefront.auth import StorefrontAuthentication
from storefront.errors import StorefrontError, api_exception_handler, new_request_id
from storefront.tenancy import resolve_store
from storefront.throttling import AuthThrottle, ReadThrottle, WriteThrottle

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def _allowed_origins() -> set[str]:
    return {origin.rstrip("/") for origin in settings.STOREFRONT.get("ALLOWED_ORIGINS", []) if origin}


class StorefrontAPIView(APIView):
    """Resolves the tenant from the URL, applies the contract error envelope and rate limits.

    Customer authentication is supplied by ``authentication_classes`` (see ``storefront.auth``);
    guests are allowed everywhere and views that need a customer check it explicitly.
    """

    permission_classes = [AllowAny]
    authentication_classes = [StorefrontAuthentication]
    renderer_classes = [JSONRenderer]
    parser_classes = [JSONParser]
    auth_throttled = False
    # Public catalog reads may be cached by the Next.js data cache; everything else is per-visitor.
    public_cacheable = False

    business_slug: str | None = None

    def dispatch(self, request, *args: Any, **kwargs: Any):
        self.business_slug = kwargs.pop("business_slug", None)
        request.request_id = request.headers.get("X-Request-Id") or new_request_id()
        return super().dispatch(request, *args, **kwargs)

    def initial(self, request, *args: Any, **kwargs: Any) -> None:
        self.store = resolve_store(self.business_slug)
        self.business = self.store.business
        request.storefront = self.store
        if request.method not in SAFE_METHODS:
            self._check_origin(request)
        super().initial(request, *args, **kwargs)

    def _check_origin(self, request) -> None:
        allowed = _allowed_origins()
        origin = request.headers.get("Origin")
        if allowed and origin and origin.rstrip("/") not in allowed:
            raise StorefrontError(403, "FORBIDDEN", "Origin not allowed.")

    def get_throttles(self):
        if self.auth_throttled and self.request.method not in SAFE_METHODS:
            return [AuthThrottle(), WriteThrottle()]
        if self.request.method in SAFE_METHODS:
            return [ReadThrottle()]
        return [WriteThrottle()]

    def get_exception_handler(self):
        return api_exception_handler

    def finalize_response(self, request, response, *args: Any, **kwargs: Any):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["X-Request-Id"] = getattr(request, "request_id", None) or new_request_id()
        if not (self.public_cacheable and request.method in SAFE_METHODS):
            response["Cache-Control"] = "private, no-store"
        return response


class UnknownRouteView(StorefrontAPIView):
    """JSON 404 for any unmatched ``/v1`` path (the contract checker requires the envelope)."""

    def initial(self, request, *args: Any, **kwargs: Any) -> None:
        raise StorefrontError(404, "NOT_FOUND", "Resource not found.")

    def get(self, request, *args: Any, **kwargs: Any):  # pragma: no cover - initial() raises
        raise StorefrontError(404, "NOT_FOUND", "Resource not found.")

    post = put = patch = delete = get
