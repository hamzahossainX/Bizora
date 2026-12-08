"""Store configuration, home content and newsletter."""

from __future__ import annotations

from typing import Any

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email

from storefront.errors import StorefrontError
from storefront.models import HomeContent, NewsletterSubscriber, StorefrontSettings
from storefront.presenters import present_store


def store_payload(store: StorefrontSettings) -> dict[str, Any]:
    return present_store(store)


def home_payload(store: StorefrontSettings) -> dict[str, Any]:
    home = HomeContent.objects.filter(business=store.business).first()
    if home is None:
        raise StorefrontError(404, "NOT_FOUND", "Home content is not configured.")
    return home.content


def subscribe(store: StorefrontSettings, body: Any) -> dict[str, Any]:
    email = body.get("email") if isinstance(body, dict) else None
    try:
        validate_email(email)
    except (DjangoValidationError, TypeError):
        raise StorefrontError(
            400,
            "VALIDATION_FAILED",
            "Some fields are not valid.",
            {"email": ["Enter a valid email address."]},
        )
    NewsletterSubscriber.objects.get_or_create(business=store.business, email=str(email).strip().lower())
    return {"status": "subscribed"}
