"""Build exact camelCase response bodies for the back office contract."""

from __future__ import annotations

import copy
from typing import Any, Iterable

from django.conf import settings

from backoffice.constants import BADGES, ORDER_STATUS_TRANSITIONS, PAYMENT_STATUS_TRANSITIONS
from backoffice.models import Media, OrderEvent, StaffUser
from storefront.models import Category, Customer, Order, Product, ProductImage, StoreConfig, Variant
from storefront.presenters import (
    image as storefront_image,
    iso,
    money,
    present_order,
    product_stock_status,
    present_variant as present_storefront_variant,
)

_DEFAULT_MEDIA_ID = "med_0001"


def paginated(items: list[Any], page: int, page_size: int, total_items: int) -> dict[str, Any]:
    total_pages = (total_items + page_size - 1) // page_size or 1
    return {
        "items": items,
        "page": page,
        "pageSize": page_size,
        "totalItems": total_items,
        "totalPages": total_pages,
    }


def present_staff(staff: StaffUser) -> dict[str, Any]:
    return {
        "id": staff.public_id,
        "email": staff.email,
        "name": staff.name,
        "role": staff.role,
        "lastSignInAt": iso(staff.last_sign_in_at),
    }


def present_meta() -> dict[str, Any]:
    config = settings.BACKOFFICE
    return {
        "maxUploadBytes": config["MAX_UPLOAD_BYTES"],
        "allowedImageTypes": list(config["ALLOWED_IMAGE_TYPES"]),
        "maxImagesPerProduct": config["MAX_IMAGES_PER_PRODUCT"],
        "badges": list(BADGES),
        "orderStatusTransitions": {
            key: list(value) for key, value in ORDER_STATUS_TRANSITIONS.items()
        },
        "paymentStatusTransitions": {
            key: list(value) for key, value in PAYMENT_STATUS_TRANSITIONS.items()
        },
    }


def media_url(media: Media) -> str:
    return media.url or f"/api/store/media/{media.public_id}"


def _media_id_for_url(url: str | None) -> str:
    if not url:
        return _DEFAULT_MEDIA_ID
    media_id = Media.objects.filter(url=url).values_list("public_id", flat=True).first()
    return media_id or _DEFAULT_MEDIA_ID


def image_ref(value: Any, media_id: str | None = None) -> dict[str, Any] | None:
    """Present a storefront image as an ImageRef tied to a media record."""
    if value is None:
        return None
    if isinstance(value, ProductImage):
        resolved_id = media_id or value.media_id or _media_id_for_url(value.url)
        return {
            "mediaId": resolved_id,
            "url": value.url,
            "alt": value.alt,
            "width": value.width,
            "height": value.height,
        }
    if isinstance(value, dict):
        if not value.get("url"):
            return None
        resolved_id = media_id or value.get("mediaId") or _media_id_for_url(value["url"])
        return {
            "mediaId": resolved_id,
            "url": value["url"],
            "alt": value.get("alt", ""),
            "width": value["width"],
            "height": value["height"],
        }
    presented = storefront_image(value)
    if presented is None:
        return None
    return {
        "mediaId": media_id or _media_id_for_url(presented["url"]),
        **presented,
    }


def present_media(media: Media, usage: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    return {
        "id": media.public_id,
        "url": media_url(media),
        "alt": media.alt,
        "width": media.width,
        "height": media.height,
        "contentType": media.content_type,
        "sizeBytes": media.size_bytes,
        "filename": media.filename,
        "createdAt": iso(media.created_at),
        "usage": usage or [],
    }


def present_category(
    category: Category, position: int | None = None, product_count: int | None = None
) -> dict[str, Any]:
    if product_count is None:
        product_count = category.products.count()
    return {
        "id": category.public_id,
        "slug": category.slug,
        "name": category.name,
        "description": category.description,
        "image": image_ref(category.image),
        "productCount": product_count,
        "position": category.position if position is None else position,
        "createdAt": iso(category.created_at),
        "updatedAt": iso(category.updated_at),
    }


def _product_variants(product: Product) -> list[Variant]:
    variants = getattr(product, "_prefetched_variants", None)
    if variants is None:
        variants = list(product.variants.all())
        product._prefetched_variants = variants
    return variants


def present_product_list_item(product: Product, currency: str) -> dict[str, Any]:
    variants = _product_variants(product)
    first_image = product.images.first()
    return {
        "id": product.public_id,
        "slug": product.slug,
        "name": product.name,
        "subtitle": product.subtitle,
        "category": {
            "id": product.category.public_id,
            "slug": product.category.slug,
            "name": product.category.name,
        },
        "price": money(product.price_amount, currency),
        "compareAtPrice": (
            money(product.compare_at_amount, currency)
            if product.compare_at_amount is not None
            else None
        ),
        "image": image_ref(first_image),
        "badges": product.badges,
        "isActive": product.is_active,
        "stockStatus": product_stock_status(product, variants),
        "totalStock": sum(variant.available_quantity for variant in variants),
        "variantCount": len(variants),
        "updatedAt": iso(product.updated_at),
    }


def present_product(product: Product, currency: str) -> dict[str, Any]:
    variants = _product_variants(product)
    return {
        "id": product.public_id,
        "slug": product.slug,
        "name": product.name,
        "subtitle": product.subtitle,
        "categoryId": product.category.public_id,
        "defaultVariantId": product.default_variant_id,
        "description": product.description,
        "details": product.details,
        "badges": product.badges,
        "isActive": product.is_active,
        "position": product.position,
        "options": product.options,
        "variants": [present_storefront_variant(variant, currency) for variant in variants],
        "images": [image_ref(item) for item in product.images.all()],
        "price": money(product.price_amount, currency),
        "compareAtPrice": (
            money(product.compare_at_amount, currency)
            if product.compare_at_amount is not None
            else None
        ),
        "stockStatus": product_stock_status(product, variants),
        "storefrontUrl": f"/products/{product.slug}",
        "createdAt": iso(product.created_at),
        "updatedAt": iso(product.updated_at),
    }


def present_inventory_row(
    variant: Variant, product: Product, image: dict[str, Any] | None
) -> dict[str, Any]:
    return {
        "variantId": variant.public_id,
        "productId": product.public_id,
        "productName": product.name,
        "productSlug": product.slug,
        "sku": variant.sku,
        "variantTitle": variant.title,
        "image": image,
        "availableQuantity": variant.available_quantity,
        "stockStatus": variant.stock_status,
        "updatedAt": iso(product.updated_at),
    }


def present_order_list_item(order: Order, currency: str) -> dict[str, Any]:
    lines = getattr(order, "_prefetched_lines", None)
    if lines is None:
        lines = list(order.lines.all())
        order._prefetched_lines = lines
    address = order.shipping_address or {}
    return {
        "number": order.number,
        "status": order.status,
        "paymentStatus": order.payment_status,
        "placedAt": iso(order.placed_at),
        "customer": {
            "id": order.customer.public_id if order.customer_id else None,
            "name": f"{address.get('firstName', '')} {address.get('lastName', '')}".strip(),
            "email": order.email,
        },
        "itemCount": sum(line.quantity for line in lines),
        "total": money(order.total_amount, currency),
        "paymentMethodLabel": order.payment_method_label,
    }


def present_order_event(event: OrderEvent) -> dict[str, Any]:
    return {
        "at": iso(event.occurred_at),
        "type": event.event_type,
        "from": event.from_status,
        "to": event.to_status,
        "by": event.actor,
        "note": event.note,
    }


def present_admin_order(order: Order, currency: str) -> dict[str, Any]:
    result = present_order(order, currency)
    result.update(
        {
            "customerId": order.customer.public_id if order.customer_id else None,
            "staffNote": order.staff_note,
            "history": [present_order_event(event) for event in order.events.all()],
            "updatedAt": iso(order.updated_at),
        }
    )
    return result


def present_customer_list_item(
    customer: Customer, stats: dict[str, Any], currency: str
) -> dict[str, Any]:
    return {
        "id": customer.public_id,
        "email": customer.email,
        "firstName": customer.first_name,
        "lastName": customer.last_name,
        "createdAt": iso(customer.created_at),
        "isActive": customer.is_active,
        "orderCount": stats["orderCount"],
        "totalSpent": money(stats["totalSpent"], currency),
        "lastOrderAt": stats["lastOrderAt"],
    }


def present_customer(
    customer: Customer, stats: dict[str, Any], currency: str
) -> dict[str, Any]:
    result = present_customer_list_item(customer, stats, currency)
    result.update(
        {
            "orders": stats["recentOrders"],
            "newsletterSubscribed": stats["newsletterSubscribed"],
        }
    )
    return result


def present_home(content: dict[str, Any], updated_at: Any) -> dict[str, Any]:
    result = copy.deepcopy(content)
    result["hero"]["image"] = image_ref(result["hero"]["image"])
    result["editorial"]["image"] = image_ref(result["editorial"]["image"])
    result["updatedAt"] = iso(updated_at)
    return result


def present_settings(store: StoreConfig, updated_at: Any) -> dict[str, Any]:
    currency = store.currency
    return {
        "store": {
            "name": store.name,
            "tagline": store.tagline,
            "supportEmail": store.support_email,
            "currency": currency,
            "locale": store.locale,
            "taxRateBps": store.tax_rate_bps,
            "taxLabel": store.tax_label,
            "maxQuantityPerLine": store.max_quantity_per_line,
            "freeShippingThreshold": (
                money(store.free_shipping_threshold_amount, currency)
                if store.free_shipping_threshold_amount is not None
                else None
            ),
        },
        "shippingMethods": [
            {
                "id": method.external_id,
                "label": method.label,
                "description": method.description,
                "price": money(method.price_amount, currency),
                "freeOverThreshold": method.free_over_threshold,
                "estimatedDays": {
                    "min": method.estimated_min_days,
                    "max": method.estimated_max_days,
                },
                "isActive": method.is_active,
                "position": method.position,
            }
            for method in store.shipping_methods.all()
        ],
        "paymentMethods": [
            {
                "id": method.external_id,
                "label": method.label,
                "description": method.description,
                "enabled": method.enabled,
                "position": method.position,
            }
            for method in store.payment_methods.all()
        ],
        "countries": [
            {"code": country.code, "name": country.name} for country in store.countries.all()
        ],
        "updatedAt": iso(updated_at),
    }


def present_newsletter_subscriber(subscriber: Any) -> dict[str, Any]:
    return {"email": subscriber.email, "createdAt": iso(subscriber.created_at)}
