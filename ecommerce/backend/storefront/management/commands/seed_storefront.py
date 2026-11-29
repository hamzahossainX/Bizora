"""Seed storefront and back office demo data from the frontend fixtures."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime
from pathlib import Path
from typing import Any

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand
from django.db import transaction

from backoffice.models import Media, OrderEvent, StaffLoginAttempt, StaffSession, StaffUser
from storefront.models import (
    Cart,
    CartLine,
    Category,
    CheckoutIdempotency,
    Country,
    Customer,
    CustomerSession,
    HomeContent,
    LoginAttempt,
    NewsletterSubscriber,
    Order,
    OrderLine,
    PaymentMethod,
    Product,
    ProductImage,
    ShippingMethod,
    StoreConfig,
    Variant,
)

FIXTURE_DIR = Path(settings.BASE_DIR) / "storefront" / "fixtures"


def load_fixture(name: str) -> dict[str, Any]:
    return json.loads((FIXTURE_DIR / name).read_text(encoding="utf-8"))


def parse_dt(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class Command(BaseCommand):
    help = "Seed storefront catalog, demo data and back office staff/media library."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--reset",
            action="store_true",
            help="Delete all storefront rows before seeding.",
        )

    def handle(self, *args, **options) -> None:
        with transaction.atomic():
            if options["reset"]:
                self._reset()

            media_by_url = self._media_id_by_url()
            store = self._seed_store()
            self._seed_home(media_by_url)
            categories = self._seed_categories(media_by_url)
            self._seed_products(categories, media_by_url)
            self._seed_customers()
            self._seed_orders(store)
            self._seed_staff()
            self._seed_media(media_by_url)
            self._seed_newsletter()

        self.stdout.write(
            self.style.SUCCESS(
                "Storefront seeded: "
                f"categories={Category.objects.count()} "
                f"products={Product.objects.count()} "
                f"variants={Variant.objects.count()} "
                f"customers={Customer.objects.count()} "
                f"orders={Order.objects.count()} "
                f"staff={StaffUser.objects.count()} "
                f"media={Media.objects.count()} "
                f"newsletter={NewsletterSubscriber.objects.count()}"
            )
        )

    @staticmethod
    def _reset() -> None:
        CheckoutIdempotency.objects.all().delete()
        OrderLine.objects.all().delete()
        Order.objects.all().delete()
        CartLine.objects.all().delete()
        Cart.objects.all().delete()
        CustomerSession.objects.all().delete()
        LoginAttempt.objects.all().delete()
        NewsletterSubscriber.objects.all().delete()
        Customer.objects.all().delete()
        Variant.objects.all().delete()
        ProductImage.objects.all().delete()
        Product.objects.all().delete()
        Category.objects.all().delete()
        HomeContent.objects.all().delete()
        ShippingMethod.objects.all().delete()
        PaymentMethod.objects.all().delete()
        Country.objects.all().delete()
        StoreConfig.objects.all().delete()
        OrderEvent.objects.all().delete()
        StaffLoginAttempt.objects.all().delete()
        StaffSession.objects.all().delete()
        StaffUser.objects.all().delete()
        Media.objects.all().delete()

    @staticmethod
    def _seed_store() -> StoreConfig:
        data = load_fixture("store.json")
        threshold = data.get("freeShippingThreshold")
        store, _ = StoreConfig.objects.update_or_create(
            singleton=1,
            defaults={
                "name": data["name"],
                "tagline": data["tagline"],
                "currency": data["currency"],
                "locale": data["locale"],
                "support_email": data["supportEmail"],
                "tax_rate_bps": data["taxRateBps"],
                "tax_label": data["taxLabel"],
                "max_quantity_per_line": data["maxQuantityPerLine"],
                "free_shipping_threshold_amount": threshold["amount"] if threshold else None,
            },
        )

        ShippingMethod.objects.filter(store=store).delete()
        for position, method in enumerate(data["shippingMethods"]):
            ShippingMethod.objects.create(
                store=store,
                external_id=method["id"],
                label=method["label"],
                description=method["description"],
                price_amount=method["price"]["amount"],
                free_over_threshold=method["freeOverThreshold"],
                estimated_min_days=method["estimatedDays"]["min"],
                estimated_max_days=method["estimatedDays"]["max"],
                position=position,
            )

        PaymentMethod.objects.filter(store=store).delete()
        for position, method in enumerate(data["paymentMethods"]):
            PaymentMethod.objects.create(
                store=store,
                external_id=method["id"],
                label=method["label"],
                description=method["description"],
                enabled=method["enabled"],
                position=position,
            )

        Country.objects.filter(store=store).delete()
        for position, country in enumerate(data["countries"]):
            Country.objects.create(
                store=store,
                code=country["code"],
                name=country["name"],
                position=position,
            )
        return store

    @staticmethod
    def _media_id_by_url() -> dict[str, str]:
        """Match the admin mock's deterministic media ids for fixture images."""
        urls: list[str] = []
        for product in load_fixture("products.json")["items"]:
            urls.extend(image["url"] for image in product["images"])
        for category in load_fixture("categories.json")["items"]:
            if category.get("image"):
                urls.append(category["image"]["url"])
        home = load_fixture("home.json")
        for section in ("hero", "editorial"):
            image = home.get(section, {}).get("image")
            if image:
                urls.append(image["url"])

        unique: list[str] = []
        for url in urls:
            if url not in unique:
                unique.append(url)
        return {
            url: f"med_{index:04d}" for index, url in enumerate(unique, start=1)
        }

    @staticmethod
    def _with_media_id(image: dict[str, Any] | None, media_by_url: dict[str, str]) -> dict[str, Any] | None:
        if not image:
            return None
        result = dict(image)
        result["mediaId"] = media_by_url.get(image["url"], "")
        return result

    @staticmethod
    def _seed_home(media_by_url: dict[str, str]) -> None:
        content = load_fixture("home.json")
        for section in ("hero", "editorial"):
            if content.get(section, {}).get("image"):
                content[section]["image"] = Command._with_media_id(
                    content[section]["image"], media_by_url
                )
        HomeContent.objects.update_or_create(singleton=1, defaults={"content": content})

    @staticmethod
    def _seed_categories(media_by_url: dict[str, str]) -> dict[str, Category]:
        categories: dict[str, Category] = {}
        for position, item in enumerate(load_fixture("categories.json")["items"]):
            category, _ = Category.objects.update_or_create(
                public_id=item["id"],
                defaults={
                    "slug": item["slug"],
                    "name": item["name"],
                    "description": item["description"],
                    "image": Command._with_media_id(item.get("image"), media_by_url),
                    "position": position,
                },
            )
            categories[category.slug] = category
        return categories

    @staticmethod
    def _seed_products(
        categories: dict[str, Category], media_by_url: dict[str, str]
    ) -> None:
        for position, item in enumerate(load_fixture("products.json")["items"]):
            product, _ = Product.objects.update_or_create(
                public_id=item["id"],
                defaults={
                    "slug": item["slug"],
                    "name": item["name"],
                    "subtitle": item["subtitle"],
                    "category": categories[item["category"]["slug"]],
                    "price_amount": item["price"]["amount"],
                    "compare_at_amount": (
                        item["compareAtPrice"]["amount"] if item["compareAtPrice"] else None
                    ),
                    "badges": item["badges"],
                    "swatches": item["swatches"],
                    "description": item["description"],
                    "details": item["details"],
                    "options": item["options"],
                    "default_variant_id": item["defaultVariantId"],
                    "created_at": parse_dt(item["createdAt"]),
                    "position": position,
                },
            )

            ProductImage.objects.filter(product=product).delete()
            for image_position, image in enumerate(item["images"]):
                ProductImage.objects.create(
                    product=product,
                    media_id=media_by_url.get(image["url"], ""),
                    url=image["url"],
                    alt=image["alt"],
                    width=image["width"],
                    height=image["height"],
                    position=image_position,
                )

            Variant.objects.filter(product=product).delete()
            for variant_position, variant in enumerate(item["variants"]):
                Variant.objects.create(
                    product=product,
                    public_id=variant["id"],
                    sku=variant["sku"],
                    title=variant["title"],
                    options=variant["options"],
                    price_amount=variant["price"]["amount"],
                    compare_at_amount=(
                        variant["compareAtPrice"]["amount"] if variant["compareAtPrice"] else None
                    ),
                    available_quantity=variant["availableQuantity"],
                    position=variant_position,
                )

    @staticmethod
    def _seed_customers() -> None:
        for item in load_fixture("users.json")["items"]:
            email = item["email"].lower()
            Customer.objects.update_or_create(
                public_id=item["id"],
                defaults={
                    "username": email,
                    "email": email,
                    "first_name": item["firstName"],
                    "last_name": item["lastName"],
                    "password": make_password(item["password"]),
                    "created_at": parse_dt(item["createdAt"]),
                },
            )

    @staticmethod
    def _seed_orders(store: StoreConfig) -> None:
        for item in load_fixture("orders.json")["items"]:
            customer = Customer.objects.filter(public_id=item["customerId"]).first()
            order, _ = Order.objects.update_or_create(
                public_id=item["id"],
                defaults={
                    "number": item["number"],
                    "customer": customer,
                    "confirmation_token_hash": hash_token(item["confirmationToken"]),
                    "email": item["email"],
                    "phone": item["phone"],
                    "shipping_address": item["shippingAddress"],
                    "shipping_method_id": item["shippingMethod"]["id"],
                    "shipping_method_label": item["shippingMethod"]["label"],
                    "shipping_method_price_amount": item["shippingMethod"]["price"]["amount"],
                    "payment_method_id": item["paymentMethod"]["id"],
                    "payment_method_label": item["paymentMethod"]["label"],
                    "note": item.get("note"),
                    "status": item["status"],
                    "payment_status": item["paymentStatus"],
                    "placed_at": parse_dt(item["placedAt"]),
                    "subtotal_amount": item["subtotal"]["amount"],
                    "shipping_amount": item["shipping"]["amount"],
                    "tax_amount": item["tax"]["amount"],
                    "total_amount": item["total"]["amount"],
                    "currency": store.currency,
                },
            )

            OrderLine.objects.filter(order=order).delete()
            for position, line in enumerate(item["lines"]):
                OrderLine.objects.create(
                    public_id=line["id"],
                    order=order,
                    product_slug=line["productSlug"],
                    product_name=line["productName"],
                    variant_title=line["variantTitle"],
                    sku=line["sku"],
                    image=line.get("image"),
                    unit_price_amount=line["unitPrice"]["amount"],
                    quantity=line["quantity"],
                    line_total_amount=line["lineTotal"]["amount"],
                    position=position,
                )

    @staticmethod
    def _seed_staff() -> None:
        for item in load_fixture("staff.json")["items"]:
            StaffUser.objects.update_or_create(
                public_id=item["id"],
                defaults={
                    "email": item["email"],
                    "name": item["name"],
                    "role": item["role"],
                    "password": make_password(item["password"]),
                    "is_active": True,
                },
            )

    @staticmethod
    def _seed_media(media_by_url: dict[str, str]) -> None:
        created_at = parse_dt("2026-06-01T09:00:00Z")
        details: dict[str, dict[str, Any]] = {}

        for product in load_fixture("products.json")["items"]:
            for image in product["images"]:
                details.setdefault(
                    image["url"],
                    {"alt": image["alt"] or product["name"], "width": image["width"], "height": image["height"]},
                )
        for category in load_fixture("categories.json")["items"]:
            image = category.get("image")
            if image:
                details.setdefault(
                    image["url"],
                    {"alt": image["alt"] or category["name"], "width": image["width"], "height": image["height"]},
                )
        home = load_fixture("home.json")
        for section, fallback in (("hero", "Hero"), ("editorial", "Editorial")):
            image = home.get(section, {}).get("image")
            if image:
                details.setdefault(
                    image["url"],
                    {"alt": image["alt"] or fallback, "width": image["width"], "height": image["height"]},
                )

        for url, media_id in media_by_url.items():
            item = details[url]
            Media.objects.update_or_create(
                public_id=media_id,
                defaults={
                    "url": url,
                    "alt": item["alt"],
                    "width": item["width"],
                    "height": item["height"],
                    "content_type": "image/jpeg",
                    "size_bytes": 0,
                    "filename": url.split("/")[-1] or "image.jpg",
                },
            )
            Media.objects.filter(public_id=media_id).update(created_at=created_at)

    @staticmethod
    def _seed_newsletter() -> None:
        for item in load_fixture("newsletter.json")["items"]:
            email = item["email"]
            NewsletterSubscriber.objects.get_or_create(email=email)
            NewsletterSubscriber.objects.filter(email=email).update(
                created_at=parse_dt(item["createdAt"])
            )
