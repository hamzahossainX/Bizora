"""DRF authentication for JWT cookies and bearer tokens."""

from __future__ import annotations

from typing import Any

from rest_framework.authentication import BaseAuthentication

from storefront.errors import StorefrontError
from storefront.services.identity import token_from_request, validate_token


class StorefrontPrincipal:
    """Minimal authenticated user object exposed as ``request.user``."""

    is_authenticated = True

    def __init__(self, customer: Any) -> None:
        self.customer = customer

    def __getattr__(self, name: str) -> Any:
        return getattr(self.customer, name)


class StorefrontAuthentication(BaseAuthentication):
    """Invalid tokens are treated as guests; auth-required views check explicitly."""

    def authenticate(self, request: Any) -> tuple[StorefrontPrincipal, str] | None:
        token = token_from_request(request)
        if not token:
            return None
        customer = validate_token(token)
        if customer is None:
            return None
        return StorefrontPrincipal(customer), token


def require_customer(request: Any) -> Any:
    customer = getattr(getattr(request, "user", None), "customer", None)
    if customer is None:
        raise StorefrontError(401, "UNAUTHENTICATED", "Please sign in.")
    return customer
