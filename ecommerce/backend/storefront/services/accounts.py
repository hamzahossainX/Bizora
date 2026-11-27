"""Customer registration and sign-in business logic."""

from __future__ import annotations

import re
from datetime import timedelta
from typing import Any

from django.contrib.auth.hashers import check_password, make_password
from django.utils import timezone

from storefront.errors import StorefrontError
from storefront.models import Customer, LoginAttempt


def _next_customer_id() -> str:
    max_sequence = 0
    for public_id in Customer.objects.values_list("public_id", flat=True):
        match = re.fullmatch(r"cus_(\d+)", public_id)
        if match:
            max_sequence = max(max_sequence, int(match.group(1)))
    return f"cus_{max_sequence + 1:03d}"


def register(body: dict[str, Any]) -> Customer:
    email = str(body["email"]).lower()
    if Customer.objects.filter(email__iexact=email).exists():
        raise StorefrontError(
            409,
            "EMAIL_TAKEN",
            "An account with this email already exists.",
            {"email": ["An account with this email already exists."]},
        )

    return Customer.objects.create(
        public_id=_next_customer_id(),
        username=email,
        email=email,
        first_name=body["firstName"],
        last_name=body["lastName"],
        password=make_password(body["password"]),
        created_at=timezone.now(),
    )


def sign_in(body: dict[str, Any]) -> Customer:
    email_value = body.get("email") or body.get("username") or ""
    email = str(email_value).lower()
    password = str(body.get("password") or "")

    window_start = timezone.now() - timedelta(seconds=60)
    recent_failures = LoginAttempt.objects.filter(
        email=email, successful=False, occurred_at__gte=window_start
    ).count()
    if recent_failures >= 5:
        raise StorefrontError(
            429,
            "RATE_LIMITED",
            "Too many attempts. Try again in 60 seconds.",
            details={"retryAfterSeconds": 60},
            headers={"Retry-After": "60"},
        )

    customer = Customer.objects.filter(email__iexact=email).first()
    if customer is None or not check_password(password, customer.password):
        LoginAttempt.objects.create(email=email, successful=False)
        raise StorefrontError(401, "INVALID_CREDENTIALS", "Invalid email or password.")

    LoginAttempt.objects.filter(email=email).delete()
    return customer
