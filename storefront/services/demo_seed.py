"""Load the bundled demo storefront fixtures into a business (idempotent)."""

from __future__ import annotations

from typing import Any

from django.contrib.auth import get_user_model

from app import models as core
from storefront.models import Category, NewsletterSubscriber, StorefrontProduct, StorefrontVariant
from storefront.services.catalog_sync import upsert_category, upsert_product
from storefront.services.provisioning import enable_storefront, load_fixture


def seed(business: core.Business) -> dict[str, Any]:
    store = enable_storefront(business)
    for position, category in enumerate(load_fixture("categories.json")["items"]):
        upsert_category(business, category, position=position)
    for position, product in enumerate(load_fixture("products.json")["items"]):
        upsert_product(store, product, position=position)
    for subscriber in load_fixture("newsletter.json")["items"]:
        NewsletterSubscriber.objects.get_or_create(business=business, email=subscriber["email"].strip().lower())
    return {
        "business": business.id,
        "categories": Category.objects.filter(business=business).count(),
        "products": StorefrontProduct.objects.filter(business=business).count(),
        "variants": StorefrontVariant.objects.filter(business=business).count(),
        "newsletter": NewsletterSubscriber.objects.filter(business=business).count(),
    }


# Demo back office logins used by the admin contract suite (local development only).
DEMO_STAFF = (
    ("admin@aurelo.test", "Rahim", "Uddin", "admin-pass-123", "MANAGER"),
    ("viewer@aurelo.test", "Mitu", "Akter", "viewer-pass-123", "VIEWER"),
)


def seed_staff(business: core.Business) -> list[str]:
    """Create demo staff users with memberships. Existing users keep their password."""
    User = get_user_model()
    created = []
    for email, first_name, last_name, password, role in DEMO_STAFF:
        user = User.objects.filter(username=email).first()
        if user is None:
            user = User(username=email, email=email, first_name=first_name, last_name=last_name)
            user.set_password(password)
            user.save()
            created.append(email)
        core.BusinessMembership.objects.update_or_create(
            business=business, user=user, defaults={"role": role, "is_active": True}
        )
    return created
