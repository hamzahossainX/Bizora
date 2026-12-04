"""Mutating back office API views.

Every write route requires an active staff session with the ``admin`` role. Optimistic
concurrency is enforced through ``expectedUpdatedAt`` and reported as ``STALE_WRITE``.
"""

from __future__ import annotations

from typing import Any

from django.db import transaction
from django.utils import timezone
from rest_framework.request import Request
from rest_framework.response import Response

from backoffice.auth import require_admin
from backoffice.constants import ORDER_STATUS_TRANSITIONS, PAYMENT_STATUS_TRANSITIONS
from backoffice.models import Media, OrderEvent
from backoffice.presenters import (
    media_url,
    present_admin_order,
    present_category,
    present_home,
    present_inventory_row,
    present_product,
    present_settings,
)
from backoffice.read_views import (
    CategoryListView,
    HomeContentView,
    OrderDetailView,
    ProductDetailView,
    ProductListView,
    SettingsView,
    get_store,
)
from backoffice.serializers import (
    CategoryInputSerializer,
    CategoryReorderSerializer,
    CreateShippingMethodInputSerializer,
    HomeContentInputSerializer,
    InventoryAdjustSerializer,
    OrderUpdateSerializer,
    PaymentMethodInputSerializer,
    ProductInputSerializer,
    ProductStatusSerializer,
    ShippingMethodInputSerializer,
    StoreSettingsInputSerializer,
)
from backoffice.services import catalog
from backoffice.views import BackofficeAPIView
from storefront.errors import StorefrontError
from storefront.models import (
    Category,
    HomeContent,
    Order,
    PaymentMethod,
    Product,
    ShippingMethod,
    StoreConfig,
    Variant,
)
from storefront.presenters import iso
from storefront.services.webhooks import (
    enqueue_outbox_event,
    order_status_changed_payload,
    product_upserted_payload,
)

_STALE_MESSAGE = "Someone else changed this while you were editing. Review the latest version."


def _check_stale(expected: str | None, current_at: str | None, current: Any) -> None:
    if expected and current_at and expected != current_at:
        raise StorefrontError(
            409, "STALE_WRITE", _STALE_MESSAGE, details={"current": current}
        )


def _fresh_product(product: Product) -> Product:
    return (
        Product.objects.select_related("category")
        .prefetch_related("variants", "images")
        .get(pk=product.pk)
    )


def _fresh_order(order: Order) -> Order:
    return Order.objects.select_related("customer").prefetch_related("lines", "events").get(pk=order.pk)


def _settings_response() -> Response:
    store = (
        StoreConfig.objects.prefetch_related("shipping_methods", "payment_methods", "countries")
        .first()
    )
    return Response(present_settings(store, store.updated_at))


def _media_image(media_id: str | None, field: str) -> dict[str, Any] | None:
    if not media_id:
        return None
    media = Media.objects.filter(public_id=media_id).first()
    if media is None:
        raise StorefrontError(
            400,
            "VALIDATION_FAILED",
            "Media not found.",
            {field: ["Media not found."]},
        )
    return {
        "mediaId": media.public_id,
        "url": media_url(media),
        "alt": media.alt,
        "width": media.width,
        "height": media.height,
    }


# ---------------------------------------------------------------------------
# Products
# ---------------------------------------------------------------------------


class ProductsWriteView(ProductListView):
    def post(self, request: Request) -> Response:
        require_admin(request)
        serializer = ProductInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            product = catalog.create_product(serializer.validated_data)
            fresh = _fresh_product(product)
            enqueue_outbox_event(
                event_type="product.upserted",
                aggregate_type="product",
                aggregate_id=fresh.public_id,
                data=product_upserted_payload(fresh),
                occurred_at=fresh.updated_at,
            )
        currency = get_store().currency
        return Response(present_product(fresh, currency), status=201)


class ProductItemView(ProductDetailView):
    def patch(self, request: Request, product_id: str) -> Response:
        require_admin(request)
        product = Product.objects.filter(public_id=product_id).first()
        if product is None:
            raise StorefrontError(404, "NOT_FOUND", "Product not found.")
        currency = get_store().currency
        current = present_product(_fresh_product(product), currency)

        serializer = ProductInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        _check_stale(data.get("expectedUpdatedAt"), iso(product.updated_at), current)
        catalog.check_unique_catalog_values(product.public_id, data["slug"], data["variants"])

        with transaction.atomic():
            catalog.apply_product_input(product, data, position=product.position)
            fresh = _fresh_product(product)
            enqueue_outbox_event(
                event_type="product.upserted",
                aggregate_type="product",
                aggregate_id=fresh.public_id,
                data=product_upserted_payload(fresh),
                occurred_at=fresh.updated_at,
            )
        return Response(present_product(fresh, currency))


class ProductStatusView(BackofficeAPIView):
    def patch(self, request: Request, product_id: str) -> Response:
        require_admin(request)
        product = Product.objects.filter(public_id=product_id).first()
        if product is None:
            raise StorefrontError(404, "NOT_FOUND", "Product not found.")
        currency = get_store().currency
        current = present_product(_fresh_product(product), currency)

        serializer = ProductStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        _check_stale(data.get("expectedUpdatedAt"), iso(product.updated_at), current)

        with transaction.atomic():
            product.is_active = data["isActive"]
            product.save(update_fields=["is_active", "updated_at"])
            fresh = _fresh_product(product)
            enqueue_outbox_event(
                event_type="product.upserted",
                aggregate_type="product",
                aggregate_id=fresh.public_id,
                data=product_upserted_payload(fresh),
                occurred_at=fresh.updated_at,
            )
        return Response(present_product(fresh, currency))


# ---------------------------------------------------------------------------
# Categories
# ---------------------------------------------------------------------------


class CategoryWriteView(CategoryListView):
    def post(self, request: Request) -> Response:
        require_admin(request)
        serializer = CategoryInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if Category.objects.filter(slug=data["slug"]).exists():
            raise StorefrontError(
                409,
                "SLUG_TAKEN",
                "This URL slug is already used.",
                {"slug": ["This URL slug is already used."]},
            )

        category = Category.objects.create(
            public_id=catalog.next_category_id(data["slug"]),
            slug=data["slug"],
            name=data["name"],
            description=data.get("description", ""),
            image=_media_image(data.get("imageMediaId"), "imageMediaId"),
            position=Category.objects.count(),
        )
        return Response(present_category(category), status=201)


class CategoryItemView(BackofficeAPIView):
    def patch(self, request: Request, category_id: str) -> Response:
        require_admin(request)
        category = Category.objects.filter(public_id=category_id).first()
        if category is None:
            raise StorefrontError(404, "NOT_FOUND", "Category not found.")
        current = present_category(category)

        serializer = CategoryInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        _check_stale(data.get("expectedUpdatedAt"), iso(category.updated_at), current)

        if Category.objects.filter(slug=data["slug"]).exclude(pk=category.pk).exists():
            raise StorefrontError(
                409,
                "SLUG_TAKEN",
                "This URL slug is already used.",
                {"slug": ["This URL slug is already used."]},
            )

        category.slug = data["slug"]
        category.name = data["name"]
        category.description = data.get("description", "")
        if data.get("imageMediaId") is None:
            category.image = None
        else:
            category.image = _media_image(data["imageMediaId"], "imageMediaId")
        category.save()
        return Response(present_category(category))

    def delete(self, request: Request, category_id: str) -> Response:
        require_admin(request)
        category = Category.objects.filter(public_id=category_id).first()
        if category is None:
            raise StorefrontError(404, "NOT_FOUND", "Category not found.")
        product_count = Product.objects.filter(category=category).count()
        if product_count:
            raise StorefrontError(
                409,
                "CATEGORY_NOT_EMPTY",
                f"Move or archive its {product_count} products first.",
                details={"productCount": product_count},
            )
        category.delete()
        return Response(status=204)


class CategoryReorderView(BackofficeAPIView):
    def post(self, request: Request) -> Response:
        require_admin(request)
        serializer = CategoryReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data["ids"]

        categories = list(Category.objects.all())
        current_ids = {category.public_id for category in categories}
        if len(ids) != len(current_ids) or set(ids) != current_ids:
            raise StorefrontError(
                400, "VALIDATION_FAILED", "All category ids must be provided."
            )

        by_id = {category.public_id: category for category in categories}
        with transaction.atomic():
            for position, category_id in enumerate(ids):
                category = by_id[category_id]
                category.position = position
                category.save(update_fields=["position", "updated_at"])
        ordered = [by_id[category_id] for category_id in ids]
        return Response(
            {
                "items": [
                    present_category(category, position=position)
                    for position, category in enumerate(ordered)
                ]
            }
        )


# ---------------------------------------------------------------------------
# Inventory
# ---------------------------------------------------------------------------


class InventoryAdjustView(BackofficeAPIView):
    def post(self, request: Request) -> Response:
        require_admin(request)
        serializer = InventoryAdjustSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        changes = serializer.validated_data["changes"]

        targets: list[tuple[Variant, int]] = []
        for change in changes:
            variant = (
                Variant.objects.select_related("product")
                .filter(public_id=change["variantId"])
                .first()
            )
            if variant is None:
                raise StorefrontError(
                    404,
                    "VARIANT_NOT_FOUND",
                    "Variant not found.",
                    details={"variantId": change["variantId"]},
                )
            targets.append((variant, change["availableQuantity"]))

        now = timezone.now()
        with transaction.atomic():
            for variant, quantity in targets:
                variant.available_quantity = quantity
                variant.save(update_fields=["available_quantity"])
                Product.objects.filter(pk=variant.product_id).update(updated_at=now)
            for product_id in sorted({variant.product_id for variant, _ in targets}):
                fresh = (
                    Product.objects.select_related("category")
                    .prefetch_related("variants", "images")
                    .get(pk=product_id)
                )
                enqueue_outbox_event(
                    event_type="product.upserted",
                    aggregate_type="product",
                    aggregate_id=fresh.public_id,
                    data=product_upserted_payload(fresh),
                    occurred_at=now,
                )

        rows = []
        for variant, _quantity in targets:
            product = Product.objects.select_related("category").prefetch_related("images").get(
                pk=variant.product_id
            )
            variant.refresh_from_db()
            rows.append(
                present_inventory_row(variant, product, None)
            )
        return Response({"items": rows})


# ---------------------------------------------------------------------------
# Orders
# ---------------------------------------------------------------------------


def _restock_order_lines(order: Order, now) -> None:
    for line in order.lines.all():
        variant = Variant.objects.filter(sku=line.sku).first()
        if variant is None:
            continue
        variant.available_quantity += line.quantity
        variant.save(update_fields=["available_quantity"])
        Product.objects.filter(pk=variant.product_id).update(updated_at=now)


class OrderItemView(OrderDetailView):
    def patch(self, request: Request, number: str) -> Response:
        staff = require_admin(request)
        order = Order.objects.filter(number=number).first()
        if order is None:
            raise StorefrontError(404, "NOT_FOUND", "Order not found.")
        currency = get_store().currency
        current = present_admin_order(_fresh_order(order), currency)

        serializer = OrderUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        _check_stale(data["expectedUpdatedAt"], iso(order.updated_at), current)

        for field, transitions, current_value in (
            ("status", ORDER_STATUS_TRANSITIONS, order.status),
            ("paymentStatus", PAYMENT_STATUS_TRANSITIONS, order.payment_status),
        ):
            target = data.get(field)
            if target and target != current_value:
                allowed = transitions.get(current_value, [])
                if target not in allowed:
                    raise StorefrontError(
                        409,
                        "INVALID_TRANSITION",
                        "This change isn't allowed from the current status.",
                        details={
                            "field": field,
                            "from": current_value,
                            "to": target,
                            "allowed": allowed,
                        },
                    )

        now = timezone.now()
        events: list[OrderEvent] = []
        status_or_payment_changed = False
        with transaction.atomic():
            target_status = data.get("status")
            if target_status and target_status != order.status:
                if target_status == Order.STATUS_CANCELLED:
                    _restock_order_lines(order, now)
                events.append(
                    OrderEvent(
                        order=order,
                        occurred_at=now,
                        event_type=OrderEvent.TYPE_STATUS,
                        from_status=order.status,
                        to_status=target_status,
                        actor=staff.name,
                    )
                )
                order.status = target_status
                status_or_payment_changed = True

            target_payment = data.get("paymentStatus")
            if target_payment and target_payment != order.payment_status:
                events.append(
                    OrderEvent(
                        order=order,
                        occurred_at=now,
                        event_type=OrderEvent.TYPE_PAYMENT,
                        from_status=order.payment_status,
                        to_status=target_payment,
                        actor=staff.name,
                    )
                )
                order.payment_status = target_payment
                status_or_payment_changed = True

            if "staffNote" in data and data["staffNote"] != order.staff_note:
                events.append(
                    OrderEvent(
                        order=order,
                        occurred_at=now,
                        event_type=OrderEvent.TYPE_NOTE,
                        actor=staff.name,
                        note=data["staffNote"],
                    )
                )
                order.staff_note = data["staffNote"]

            order.save()
            for event in events:
                event.save()
            if status_or_payment_changed:
                enqueue_outbox_event(
                    event_type="order.status_changed",
                    aggregate_type="order",
                    aggregate_id=order.public_id,
                    data=order_status_changed_payload(order, note=data.get("staffNote")),
                    occurred_at=now,
                )

        return Response(present_admin_order(_fresh_order(order), currency))


# ---------------------------------------------------------------------------
# Home content
# ---------------------------------------------------------------------------


class HomeContentWriteView(HomeContentView):
    def patch(self, request: Request) -> Response:
        require_admin(request)
        home = HomeContent.objects.first()
        if home is None:
            raise StorefrontError(404, "NOT_FOUND", "Home content not found.")
        current = present_home(home.content, home.updated_at)

        serializer = HomeContentInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        _check_stale(data["expectedUpdatedAt"], iso(home.updated_at), current)

        slugs = data["featuredCategorySlugs"]
        if Category.objects.filter(slug__in=slugs).count() != len(set(slugs)):
            raise StorefrontError(
                400,
                "VALIDATION_FAILED",
                "Category does not exist.",
                {"featuredCategorySlugs": ["Category not found."]},
            )

        hero_image = _media_image(data["hero"]["imageMediaId"], "hero.imageMediaId")
        editorial_image = _media_image(
            data["editorial"]["imageMediaId"], "editorial.imageMediaId"
        )
        hero_image["alt"] = data["hero"]["imageAlt"]
        editorial_image["alt"] = data["editorial"]["imageAlt"]

        home.content = {
            "hero": {
                "eyebrow": data["hero"]["eyebrow"],
                "headline": data["hero"]["headline"],
                "subheadline": data["hero"]["subheadline"],
                "image": hero_image,
                "cta": dict(data["hero"]["cta"]),
            },
            "featuredCategorySlugs": slugs,
            "editorial": {
                "eyebrow": data["editorial"]["eyebrow"],
                "headline": data["editorial"]["headline"],
                "body": data["editorial"]["body"],
                "image": editorial_image,
                "cta": dict(data["editorial"]["cta"]),
            },
            "values": data["values"],
        }
        home.save()
        return Response(present_home(home.content, home.updated_at))


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------


class SettingsStoreView(SettingsView):
    def patch(self, request: Request) -> Response:
        require_admin(request)
        store = get_store()
        current = present_settings(store, store.updated_at)

        serializer = StoreSettingsInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        _check_stale(data["expectedUpdatedAt"], iso(store.updated_at), current)

        threshold = data["freeShippingThreshold"]
        store.name = data["name"]
        store.tagline = data["tagline"]
        store.support_email = data["supportEmail"]
        store.tax_rate_bps = data["taxRateBps"]
        store.tax_label = data["taxLabel"]
        store.max_quantity_per_line = data["maxQuantityPerLine"]
        store.free_shipping_threshold_amount = threshold["amount"] if threshold else None
        store.save()
        return _settings_response()


class ShippingMethodsView(BackofficeAPIView):
    def post(self, request: Request) -> Response:
        require_admin(request)
        serializer = CreateShippingMethodInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        store = get_store()

        if ShippingMethod.objects.filter(store=store, external_id=data["id"]).exists():
            raise StorefrontError(
                409,
                "SLUG_TAKEN",
                "This ID is already used.",
                {"id": ["This ID is already used."]},
            )

        position = store.shipping_methods.count() + store.shipping_methods.filter(
            is_active=False
        ).count()
        ShippingMethod.objects.create(
            store=store,
            external_id=data["id"],
            label=data["label"],
            description=data["description"],
            price_amount=data["price"]["amount"],
            free_over_threshold=data["freeOverThreshold"],
            estimated_min_days=data["estimatedDays"]["min"],
            estimated_max_days=data["estimatedDays"]["max"],
            is_active=data["isActive"],
            position=position,
        )
        store.save()
        return _settings_response_with_status(201)


def _settings_response_with_status(status: int) -> Response:
    response = _settings_response()
    response.status_code = status
    return response


class ShippingMethodItemView(BackofficeAPIView):
    def patch(self, request: Request, method_id: str) -> Response:
        require_admin(request)
        store = get_store()
        method = ShippingMethod.objects.filter(store=store, external_id=method_id).first()
        if method is None:
            raise StorefrontError(404, "NOT_FOUND", "Shipping method not found.")

        serializer = ShippingMethodInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if (
            method.is_active
            and not data["isActive"]
            and store.shipping_methods.filter(is_active=True).count() <= 1
        ):
            raise StorefrontError(
                409, "LAST_SHIPPING_METHOD", "Keep at least one active delivery method."
            )

        method.label = data["label"]
        method.description = data["description"]
        method.price_amount = data["price"]["amount"]
        method.free_over_threshold = data["freeOverThreshold"]
        method.estimated_min_days = data["estimatedDays"]["min"]
        method.estimated_max_days = data["estimatedDays"]["max"]
        method.is_active = data["isActive"]
        method.save()
        store.save()
        return _settings_response()

    def delete(self, request: Request, method_id: str) -> Response:
        require_admin(request)
        store = get_store()
        method = ShippingMethod.objects.filter(store=store, external_id=method_id).first()
        if method is None:
            raise StorefrontError(404, "NOT_FOUND", "Shipping method not found.")
        if method.is_active and store.shipping_methods.filter(is_active=True).count() <= 1:
            raise StorefrontError(
                409, "LAST_SHIPPING_METHOD", "Keep at least one active delivery method."
            )
        method.delete()
        store.save()
        return _settings_response()


class PaymentMethodItemView(BackofficeAPIView):
    def patch(self, request: Request, method_id: str) -> Response:
        require_admin(request)
        store = get_store()
        method = PaymentMethod.objects.filter(store=store, external_id=method_id).first()
        if method is None:
            raise StorefrontError(404, "NOT_FOUND", "Payment method not found.")

        serializer = PaymentMethodInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        enabled = serializer.validated_data["enabled"]

        if (
            method.enabled
            and not enabled
            and store.payment_methods.filter(enabled=True).count() <= 1
        ):
            raise StorefrontError(
                409, "LAST_PAYMENT_METHOD", "Keep at least one payment method enabled."
            )

        method.enabled = enabled
        method.save(update_fields=["enabled"])
        store.save()
        return _settings_response()
