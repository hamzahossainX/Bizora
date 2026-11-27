"""JWT session creation, validation and cookie helpers."""

from __future__ import annotations

import secrets
from datetime import timedelta
from typing import Any

import jwt
from django.conf import settings
from django.utils import timezone

from storefront.models import Customer, CustomerSession


def _secret() -> str:
    return settings.STOREFRONT["JWT_SECRET"]


def issue_token(customer: Customer) -> str:
    now = timezone.now()
    expires_at = now + timedelta(days=settings.STOREFRONT["JWT_LIFETIME_DAYS"])
    jti = secrets.token_hex(16)
    CustomerSession.objects.create(jti=jti, customer=customer, expires_at=expires_at)
    payload = {
        "sub": customer.public_id,
        "jti": jti,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    return jwt.encode(payload, _secret(), algorithm="HS256")


def validate_token(token: str) -> Customer | None:
    try:
        payload = jwt.decode(token, _secret(), algorithms=["HS256"])
    except jwt.InvalidTokenError:
        return None

    session = (
        CustomerSession.objects.select_related("customer")
        .filter(jti=payload.get("jti"), revoked_at__isnull=True, expires_at__gt=timezone.now())
        .first()
    )
    if session is None or session.customer.public_id != payload.get("sub"):
        return None
    if not session.customer.is_active:
        return None
    return session.customer


def revoke_token(token: str) -> None:
    try:
        payload = jwt.decode(token, _secret(), algorithms=["HS256"], options={"verify_exp": False})
    except jwt.InvalidTokenError:
        return
    CustomerSession.objects.filter(jti=payload.get("jti"), revoked_at__isnull=True).update(
        revoked_at=timezone.now()
    )


def token_from_request(request: Any) -> str | None:
    cookie_name = settings.STOREFRONT["SESSION_COOKIE"]
    token = request.COOKIES.get(cookie_name)
    if token:
        return token
    header = request.headers.get("Authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip() or None
    return None


def set_session_cookie(response: Any, token: str) -> None:
    response.set_cookie(
        settings.STOREFRONT["SESSION_COOKIE"],
        token,
        max_age=settings.STOREFRONT["COOKIE_MAX_AGE"],
        path="/",
        httponly=True,
        secure=settings.STOREFRONT["SECURE_COOKIES"],
        samesite="Lax",
    )


def set_cart_cookie(response: Any, cart_id: str) -> None:
    response.set_cookie(
        settings.STOREFRONT["CART_COOKIE"],
        cart_id,
        max_age=settings.STOREFRONT["COOKIE_MAX_AGE"],
        path="/",
        httponly=True,
        secure=settings.STOREFRONT["SECURE_COOKIES"],
        samesite="Lax",
    )


def clear_session_cookie(response: Any) -> None:
    response.delete_cookie(settings.STOREFRONT["SESSION_COOKIE"], path="/", samesite="Lax")


def clear_cart_cookie(response: Any) -> None:
    response.delete_cookie(settings.STOREFRONT["CART_COOKIE"], path="/", samesite="Lax")
