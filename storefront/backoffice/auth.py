"""Staff sessions for the back office: Bizora users + business memberships."""

from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Q
from django.utils import timezone
from rest_framework.authentication import BaseAuthentication

from app import models as core
from storefront.errors import StorefrontError
from storefront.models import AdminSession, LoginAttempt, StorefrontSettings

ROLE_ADMIN = "admin"
ROLE_VIEWER = "viewer"
# Bizora membership roles that may change the store (Bizora's "manager" level). Everyone else with
# an active membership, including OPERATOR, is read-only.
WRITE_ROLES = {"OWNER", "ADMIN", "MANAGER"}
MAX_FAILED_ATTEMPTS = 5
ATTEMPT_WINDOW_SECONDS = 60


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def staff_role(user: Any, business_id: int) -> str | None:
    """Contract role for a Bizora user in this business, or None without access.

    SEC-001: membership is required even for Django superusers.
    """
    if not user.is_active:
        return None
    membership = core.BusinessMembership.objects.filter(
        business_id=business_id, user=user, is_active=True
    ).first()
    if membership is None:
        return None
    return ROLE_ADMIN if membership.role.upper() in WRITE_ROLES else ROLE_VIEWER


class StaffPrincipal:
    is_authenticated = True
    is_anonymous = False

    def __init__(self, user: Any, role: str) -> None:
        self.user = user
        self.role = role

    @property
    def is_admin(self) -> bool:
        return self.role == ROLE_ADMIN

    @property
    def display_name(self) -> str:
        return self.user.get_full_name() or self.user.get_username()


class BackofficeAuthentication(BaseAuthentication):
    def authenticate(self, request: Any):
        store = getattr(request, "storefront", None)
        token = request.COOKIES.get(settings.STOREFRONT["ADMIN_SESSION_COOKIE"])
        if store is None or not token:
            return None
        session = (
            AdminSession.objects.select_related("user")
            .filter(
                token_hash=hash_token(token),
                business_id=store.business_id,
                revoked_at__isnull=True,
                expires_at__gt=timezone.now(),
            )
            .first()
        )
        if session is None:
            return None
        role = staff_role(session.user, store.business_id)
        if role is None:
            return None
        return StaffPrincipal(session.user, role), token


def require_staff(request: Any) -> StaffPrincipal:
    principal = getattr(request, "user", None)
    if not isinstance(principal, StaffPrincipal):
        raise StorefrontError(401, "UNAUTHENTICATED", "Please sign in.")
    return principal


def require_admin(request: Any) -> StaffPrincipal:
    staff = require_staff(request)
    if not staff.is_admin:
        raise StorefrontError(403, "FORBIDDEN", "You have view-only access.")
    return staff


def sign_in(store: StorefrontSettings, email: str, password: str) -> tuple[StaffPrincipal, str]:
    email = email.strip().lower()
    business = store.business
    attempts = LoginAttempt.objects.filter(business=business, scope=LoginAttempt.SCOPE_ADMIN, email=email)
    window_start = timezone.now() - timedelta(seconds=ATTEMPT_WINDOW_SECONDS)
    if attempts.filter(successful=False, occurred_at__gte=window_start).count() >= MAX_FAILED_ATTEMPTS:
        raise StorefrontError(
            429,
            "RATE_LIMITED",
            f"Too many attempts. Try again in {ATTEMPT_WINDOW_SECONDS} seconds.",
            details={"retryAfterSeconds": ATTEMPT_WINDOW_SECONDS},
            headers={"Retry-After": str(ATTEMPT_WINDOW_SECONDS)},
        )

    User = get_user_model()
    user = User.objects.filter(Q(email__iexact=email) | Q(username__iexact=email)).order_by("id").first()
    role = staff_role(user, business.id) if user is not None and user.check_password(password) else None
    if role is None:
        # Same answer for unknown users, wrong passwords and users without access to this store.
        LoginAttempt.objects.create(business=business, scope=LoginAttempt.SCOPE_ADMIN, email=email)
        raise StorefrontError(401, "INVALID_CREDENTIALS", "Invalid email or password.")

    attempts.delete()
    now = timezone.now()
    user.last_login = now
    user.save(update_fields=["last_login"])
    token = f"stfsess_{secrets.token_hex(24)}"
    AdminSession.objects.create(
        business=business,
        user=user,
        token_hash=hash_token(token),
        expires_at=now + timedelta(hours=settings.STOREFRONT["ADMIN_SESSION_HOURS"]),
    )
    return StaffPrincipal(user, role), token


def sign_out(token: str | None) -> None:
    if token:
        AdminSession.objects.filter(token_hash=hash_token(token), revoked_at__isnull=True).update(
            revoked_at=timezone.now()
        )


def set_session_cookie(response: Any, token: str) -> None:
    config = settings.STOREFRONT
    response.set_cookie(
        config["ADMIN_SESSION_COOKIE"],
        token,
        max_age=config["ADMIN_SESSION_HOURS"] * 3600,
        httponly=True,
        secure=config["SECURE_COOKIES"],
        samesite="Lax",
        path="/",
    )


def clear_session_cookie(response: Any) -> None:
    response.delete_cookie(settings.STOREFRONT["ADMIN_SESSION_COOKIE"], path="/", samesite="Lax")
