"""Customer registration and sign-in."""

from __future__ import annotations

import secrets
from datetime import timedelta
from typing import Any

from django.contrib.auth.hashers import check_password, make_password
from django.db import IntegrityError, transaction
from django.utils import timezone

from storefront.errors import StorefrontError
from storefront.models import CustomerAccount, LoginAttempt, StorefrontSettings
from storefront.services.customers import resolve_customer

MAX_FAILED_ATTEMPTS = 5
ATTEMPT_WINDOW_SECONDS = 60


def _email_taken() -> StorefrontError:
    message = "An account with this email already exists."
    return StorefrontError(409, "EMAIL_TAKEN", message, {"email": [message]})


@transaction.atomic
def register(store: StorefrontSettings, body: dict[str, Any]) -> CustomerAccount:
    email = str(body["email"]).strip().lower()
    business = store.business
    if CustomerAccount.objects.filter(business=business, email=email).exists():
        raise _email_taken()

    public_id = f"cus_{secrets.token_hex(6)}"
    customer = resolve_customer(
        store,
        email=email,
        first_name=body["firstName"],
        last_name=body["lastName"],
        external_id=public_id,
    )
    try:
        with transaction.atomic():
            return CustomerAccount.objects.create(
                business=business,
                customer=customer,
                public_id=public_id,
                email=email,
                first_name=body["firstName"],
                last_name=body["lastName"],
                password=make_password(body["password"]),
                created_at=timezone.now(),
            )
    except IntegrityError:
        raise _email_taken()


def sign_in(store: StorefrontSettings, body: dict[str, Any]) -> CustomerAccount:
    email = str(body.get("email") or body.get("username") or "").strip().lower()
    password = str(body.get("password") or "")
    business = store.business

    window_start = timezone.now() - timedelta(seconds=ATTEMPT_WINDOW_SECONDS)
    recent_failures = LoginAttempt.objects.filter(
        business=business,
        scope=LoginAttempt.SCOPE_CUSTOMER,
        email=email,
        successful=False,
        occurred_at__gte=window_start,
    ).count()
    if recent_failures >= MAX_FAILED_ATTEMPTS:
        raise StorefrontError(
            429,
            "RATE_LIMITED",
            f"Too many attempts. Try again in {ATTEMPT_WINDOW_SECONDS} seconds.",
            details={"retryAfterSeconds": ATTEMPT_WINDOW_SECONDS},
            headers={"Retry-After": str(ATTEMPT_WINDOW_SECONDS)},
        )

    account = CustomerAccount.objects.filter(business=business, email=email, is_active=True).first()
    if account is None or not check_password(password, account.password):
        LoginAttempt.objects.create(business=business, email=email, successful=False)
        raise StorefrontError(401, "INVALID_CREDENTIALS", "Invalid email or password.")

    LoginAttempt.objects.filter(business=business, scope=LoginAttempt.SCOPE_CUSTOMER, email=email).delete()
    return account
