"""Cookie-based staff authentication and role guards."""

from __future__ import annotations

import hashlib
from typing import Any

from django.conf import settings
from django.utils import timezone
from rest_framework.authentication import BaseAuthentication

from backoffice.models import StaffSession, StaffUser
from storefront.errors import StorefrontError


class StaffPrincipal:
    """Minimal authenticated principal exposed as ``request.user``."""

    is_authenticated = True

    def __init__(self, staff: StaffUser) -> None:
        self.staff = staff

    def __getattr__(self, name: str) -> Any:
        return getattr(self.staff, name)


def hash_session_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def resolve_session(token: str | None) -> StaffUser | None:
    if not token:
        return None
    now = timezone.now()
    session = (
        StaffSession.objects.select_related("staff")
        .filter(
            token_hash=hash_session_token(token),
            revoked_at__isnull=True,
            expires_at__gt=now,
            staff__is_active=True,
        )
        .first()
    )
    return session.staff if session else None


class BackofficeAuthentication(BaseAuthentication):
    """Resolve the dedicated staff cookie; unauthenticated requests stay anonymous."""

    def authenticate(self, request: Any) -> tuple[StaffPrincipal, str] | None:
        token = request.COOKIES.get(settings.BACKOFFICE["SESSION_COOKIE"])
        staff = resolve_session(token)
        if staff is None:
            return None
        return StaffPrincipal(staff), token


def require_staff(request: Any) -> StaffUser:
    principal = getattr(request, "user", None)
    staff = getattr(principal, "staff", None)
    if staff is None:
        raise StorefrontError(401, "UNAUTHENTICATED", "Please sign in.")
    return staff


def require_admin(request: Any) -> StaffUser:
    staff = require_staff(request)
    if not staff.is_admin:
        raise StorefrontError(403, "FORBIDDEN", "You have view-only access.")
    return staff
