"""DRF authentication for storefront customer sessions."""

from __future__ import annotations

from typing import Any

from rest_framework.authentication import BaseAuthentication

from storefront.errors import StorefrontError
from storefront.services.sessions import token_from_request, validate_token


class StorefrontPrincipal:
    """Authenticated storefront customer exposed as ``request.user``."""

    is_authenticated = True
    is_anonymous = False

    def __init__(self, account: Any) -> None:
        self.account = account


class StorefrontAuthentication(BaseAuthentication):
    """Invalid, expired or foreign-business tokens are treated as guests."""

    def authenticate(self, request: Any):
        store = getattr(request, "storefront", None)
        token = token_from_request(request)
        if store is None or not token:
            return None
        account = validate_token(token, store.business_id)
        if account is None:
            return None
        return StorefrontPrincipal(account), token


def current_account(request: Any):
    return getattr(getattr(request, "user", None), "account", None)


def require_account(request: Any):
    account = current_account(request)
    if account is None:
        raise StorefrontError(401, "UNAUTHENTICATED", "Please sign in.")
    return account
