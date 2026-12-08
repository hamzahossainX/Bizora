"""Signed customer session tokens (HttpOnly cookie ``aur_session``) and cart cookies.

Tokens are Django-signed payloads bound to a server-side ``CustomerSession`` row, so sign-out
revokes them immediately. They are only valid for the business that issued them.
"""

from __future__ import annotations

import secrets
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.core import signing
from django.utils import timezone

from storefront.models import CustomerAccount, CustomerSession

_SALT = "storefront.customer-session"


def _config() -> dict[str, Any]:
    return settings.STOREFRONT


def _key() -> str:
    return _config().get("SESSION_SECRET") or settings.SECRET_KEY


def _lifetime() -> timedelta:
    return timedelta(days=_config().get("SESSION_DAYS", 30))


def issue_token(account: CustomerAccount) -> str:
    jti = secrets.token_hex(16)
    CustomerSession.objects.create(account=account, jti=jti, expires_at=timezone.now() + _lifetime())
    payload = {"sub": account.public_id, "biz": account.business_id, "jti": jti}
    return signing.dumps(payload, key=_key(), salt=_SALT, compress=True)


def _decode(token: str, *, max_age: timedelta | None) -> dict[str, Any] | None:
    try:
        payload = signing.loads(token, key=_key(), salt=_SALT, max_age=max_age)
    except signing.BadSignature:
        return None
    return payload if isinstance(payload, dict) else None


def validate_token(token: str, business_id: int) -> CustomerAccount | None:
    payload = _decode(token, max_age=_lifetime())
    if payload is None or payload.get("biz") != business_id:
        return None
    session = (
        CustomerSession.objects.select_related("account", "account__customer")
        .filter(jti=payload.get("jti"), revoked_at__isnull=True, expires_at__gt=timezone.now())
        .first()
    )
    if session is None:
        return None
    account = session.account
    if account.public_id != payload.get("sub") or account.business_id != business_id or not account.is_active:
        return None
    return account


def revoke_token(token: str) -> None:
    payload = _decode(token, max_age=None)
    if payload is None:
        return
    CustomerSession.objects.filter(jti=payload.get("jti"), revoked_at__isnull=True).update(revoked_at=timezone.now())


def token_from_request(request: Any) -> str | None:
    token = request.COOKIES.get(_config()["SESSION_COOKIE"])
    if token:
        return token
    header = request.headers.get("Authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip() or None
    return None


def _set_cookie(response: Any, name: str, value: str) -> None:
    response.set_cookie(
        name,
        value,
        max_age=_config()["COOKIE_MAX_AGE"],
        path="/",
        httponly=True,
        secure=_config()["SECURE_COOKIES"],
        samesite="Lax",
    )


def set_session_cookie(response: Any, token: str) -> None:
    _set_cookie(response, _config()["SESSION_COOKIE"], token)


def set_cart_cookie(response: Any, cart_id: str) -> None:
    _set_cookie(response, _config()["CART_COOKIE"], cart_id)


def clear_session_cookie(response: Any) -> None:
    response.delete_cookie(_config()["SESSION_COOKIE"], path="/", samesite="Lax")


def clear_cart_cookie(response: Any) -> None:
    response.delete_cookie(_config()["CART_COOKIE"], path="/", samesite="Lax")
