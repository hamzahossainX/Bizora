"""camelCase response bodies for the back office contract (``src/lib/admin/schemas.ts``)."""

from __future__ import annotations

import copy
from typing import Any

from django.conf import settings

from storefront.backoffice.auth import StaffPrincipal
from storefront.backoffice.constants import BADGES, ORDER_STATUS_TRANSITIONS, PAYMENT_STATUS_TRANSITIONS
from storefront.backoffice.media import media_id_for_url, media_url
from storefront.models import Category, StorefrontMedia, StorefrontOrder, StorefrontProduct, StorefrontVariant
from storefront.money import money, to_minor
from storefront.presenters import (
    _order_items,
    image,
    iso,
    order_status,
    payment_status,
    present_order,
    present_variant,
    product_stock_status,
)


def present_staff(staff: StaffPrincipal) -> dict[str, Any]:
    user = staff.user
    return {
        "id": f"stf_{user.pk}",
        "email": user.email or user.get_username(),
        "name": staff.display_name,
        "role": staff.role,
        "lastSignInAt": iso(user.last_login),
    }


def present_meta() -> dict[str, Any]:
    config = settings.STOREFRONT
    return {
        "maxUploadBytes": config["MAX_UPLOAD_BYTES"],
        "allowedImageTypes": list(config["ALLOWED_IMAGE_TYPES"]),
        "maxImagesPerProduct": config["MAX_IMAGES_PER_PRODUCT"],
        "badges": list(BADGES),
        "orderStatusTransitions": {key: list(value) for key, value in ORDER_STATUS_TRANSITIONS.items()},
        "paymentStatusTransitions": {key: list(value) for key, value in PAYMENT_STATUS_TRANSITIONS.items()},
    }


def image_ref(value: Any, business_id: int) -> dict[str, Any] | None:
    """A stored image as an ImageRef tied to a media-library id."""
    if value is None:
        return None
    if isinstance(value, dict):
        if not value.get("url"):
            return None
        media_id = value.get("mediaId") or media_id_for_url(business_id, value["url"])
    else:
        media_id = getattr(value, "media_id", "") or media_id_for_url(business_id, value.url)
    return {"mediaId": media_id, **image(value)}


def present_media(media: StorefrontMedia, usage: list[dict[str, Any]] | None = None) -> dict[str, Any]:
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


def present_category(category: Category, product_count: int, position: int | None = None) -> dict[str, Any]:
    return {
        "id": category.public_id,
        "slug": category.slug,
        "name": category.name,
        "description": category.description,
        "image": image_ref(category.image, category.business_id),
        "productCount": product_count,
        "position": category.position if position is None else position,
        "createdAt": iso(category.created_at),
        "updatedAt": iso(category.updated_at),
    }


def _variants(product: StorefrontProduct) -> list[StorefrontVariant]:
    return list(product.variants.all())


def _compare_at(product: StorefrontProduct, currency: str) -> dict[str, Any] | None:
    return money(product.compare_at_amount, currency) if product.compare_at_amount is not None else None


def present_product_list_item(product: StorefrontProduct, currency: str) -> dict[str, Any]:
    variants = _variants(product)
    first_image = next(iter(product.images.all()), None)
    return {
        "id": product.public_id,
        "slug": product.slug,
        "name": product.name,
        "subtitle": product.subtitle,
        "category": {"id": product.category.public_id, "slug": product.category.slug, "name": product.category.name},
        "price": money(product.price_amount, currency),
        "compareAtPrice": _compare_at(product, currency),
        "image": image_ref(first_image, product.business_id),
        "badges": product.badges,
        "isActive": product.is_active,
        "stockStatus": product_stock_status(variants),
        "totalStock": sum(variant.available_quantity for variant in variants),
        "variantCount": len(variants),
        "updatedAt": iso(product.updated_at),
    }


def present_product(product: StorefrontProduct, currency: str) -> dict[str, Any]:
    variants = _variants(product)
    default_variant_id = product.default_variant_id
    if variants and not any(variant.public_id == default_variant_id for variant in variants):
        default_variant_id = variants[0].public_id
    return {
        "id": product.public_id,
        "slug": product.slug,
        "name": product.name,
        "subtitle": product.subtitle,
        "categoryId": product.category.public_id,
        "defaultVariantId": default_variant_id,
        "description": product.description,
        "details": product.details,
        "badges": product.badges,
        "isActive": product.is_active,
        "position": product.position,
        "options": product.options,
        "variants": [present_variant(variant, currency) for variant in variants],
        "images": [image_ref(item, product.business_id) for item in product.images.all()],
        "price": money(product.price_amount, currency),
        "compareAtPrice": _compare_at(product, currency),
        "stockStatus": product_stock_status(variants),
        "storefrontUrl": f"/products/{product.slug}",
        "createdAt": iso(product.listed_at),
        "updatedAt": iso(product.updated_at),
    }


def present_inventory_row(variant: StorefrontVariant, image_value: dict[str, Any] | None) -> dict[str, Any]:
    product = variant.product
    return {
        "variantId": variant.public_id,
        "productId": product.public_id,
        "productName": product.name,
        "productSlug": product.slug,
        "sku": variant.sku,
        "variantTitle": variant.title,
        "image": image_value,
        "availableQuantity": variant.available_quantity,
        "stockStatus": variant.stock_status,
        "updatedAt": iso(max(product.updated_at, variant.variant.updated_at)),
    }


def present_order_list_item(sf_order: StorefrontOrder) -> dict[str, Any]:
    order = sf_order.order
    address = sf_order.shipping_address or {}
    return {
        "number": sf_order.number,
        "status": order_status(order),
        "paymentStatus": payment_status(order),
        "placedAt": iso(sf_order.placed_at),
        "customer": {
            "id": sf_order.account.public_id if sf_order.account_id else None,
            "name": f"{address.get('firstName', '')} {address.get('lastName', '')}".strip(),
            "email": sf_order.email,
        },
        "itemCount": sum(item.quantity for item in _order_items(order)),
        "total": money(to_minor(order.total_amount), order.currency),
        "paymentMethodLabel": sf_order.payment_method_label,
    }


def present_admin_order(sf_order: StorefrontOrder, store: Any) -> dict[str, Any]:
    result = present_order(sf_order, store)
    history = [
        {"at": iso(sf_order.placed_at), "type": "placed", "from": None, "to": "placed", "by": None, "note": None}
    ]
    history += [
        {
            "at": iso(event.occurred_at),
            "type": event.event_type,
            "from": event.from_status,
            "to": event.to_status,
            "by": event.actor,
            "note": event.note,
        }
        for event in sf_order.events.all()
    ]
    result.update(
        {
            "customerId": sf_order.account.public_id if sf_order.account_id else None,
            "staffNote": sf_order.staff_note,
            "history": history,
            "updatedAt": iso(sf_order.updated_at),
        }
    )
    return result


def present_customer_list_item(account: Any, stats: dict[str, Any], currency: str) -> dict[str, Any]:
    return {
        "id": account.public_id,
        "email": account.email,
        "firstName": account.first_name,
        "lastName": account.last_name,
        "createdAt": iso(account.created_at),
        "isActive": account.is_active,
        "orderCount": stats["orderCount"],
        "totalSpent": money(stats["totalSpent"], currency),
        "lastOrderAt": stats["lastOrderAt"],
    }


def present_customer(account: Any, stats: dict[str, Any], currency: str) -> dict[str, Any]:
    result = present_customer_list_item(account, stats, currency)
    result.update({"orders": stats["recentOrders"], "newsletterSubscribed": stats["newsletterSubscribed"]})
    return result


def present_home(content: dict[str, Any], updated_at: Any, business_id: int) -> dict[str, Any]:
    result = copy.deepcopy(content)
    result["hero"]["image"] = image_ref(result["hero"].get("image"), business_id)
    result["editorial"]["image"] = image_ref(result["editorial"].get("image"), business_id)
    result["updatedAt"] = iso(updated_at)
    return result


def present_settings(store: Any) -> dict[str, Any]:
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
                "estimatedDays": {"min": method.estimated_min_days, "max": method.estimated_max_days},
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
        "countries": [{"code": country.code, "name": country.name} for country in store.countries.all()],
        "updatedAt": iso(store.updated_at),
    }


def present_newsletter_subscriber(subscriber: Any) -> dict[str, Any]:
    return {"email": subscriber.email, "createdAt": iso(subscriber.created_at)}
