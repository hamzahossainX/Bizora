"""Staff sign-in, session issuance and cookie helpers."""

from __future__ import annotations

import secrets
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.contrib.auth.hashers import check_password
from django.utils import timezone

from backoffice.auth import hash_session_token
from backoffice.models import StaffLoginAttempt, StaffSession, StaffUser
from storefront.errors import StorefrontError


def _recent_failures(email: str):
    window = settings.BACKOFFICE["LOGIN_WINDOW_SECONDS"]
    cutoff = timezone.now() - timedelta(seconds=window)
    StaffLoginAttempt.objects.filter(occurred_at__lt=cutoff).delete()
    return StaffLoginAttempt.objects.filter(email__iexact=email, occurred_at__gte=cutoff)


def sign_in(email: str, password: str) -> tuple[StaffUser, str]:
    normalized_email = email.strip().lower()
    config = settings.BACKOFFICE
    failures = _recent_failures(normalized_email)
    if failures.filter(successful=False).count() >= config["MAX_LOGIN_ATTEMPTS"]:
        raise StorefrontError(
            429,
            "RATE_LIMITED",
            "Too many attempts. Try again in 60 seconds.",
            details={"retryAfterSeconds": config["LOGIN_WINDOW_SECONDS"]},
            headers={"Retry-After": str(config["LOGIN_WINDOW_SECONDS"])},
        )

    staff = StaffUser.objects.filter(email__iexact=normalized_email, is_active=True).first()
    if staff is None or not check_password(password, staff.password):
        StaffLoginAttempt.objects.create(email=normalized_email, successful=False)
        raise StorefrontError(401, "INVALID_CREDENTIALS", "Invalid email or password.")

    now = timezone.now()
    StaffLoginAttempt.objects.create(email=normalized_email, successful=True)
    staff.last_sign_in_at = now
    staff.save(update_fields=["last_sign_in_at", "updated_at"])

    token = f"stfsess_{secrets.token_hex(24)}"
    StaffSession.objects.create(
        token_hash=hash_session_token(token),
        staff=staff,
        expires_at=now + timedelta(seconds=config["COOKIE_MAX_AGE"]),
    )
    return staff, token


def sign_out(token: str | None) -> None:
    if not token:
        return
    StaffSession.objects.filter(token_hash=hash_session_token(token)).update(
        revoked_at=timezone.now()
    )


def set_session_cookie(response: Any, token: str) -> None:
    config = settings.BACKOFFICE
    response.set_cookie(
        config["SESSION_COOKIE"],
        token,
        max_age=config["COOKIE_MAX_AGE"],
        httponly=True,
        secure=config["SECURE_COOKIES"],
        samesite="Lax",
        path="/",
    )


def clear_session_cookie(response: Any) -> None:
    response.delete_cookie(
        settings.BACKOFFICE["SESSION_COOKIE"],
        path="/",
        samesite="Lax",
    )
