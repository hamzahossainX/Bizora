"""Build exact camelCase response bodies for the storefront ``/v1`` contract."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from storefront.money import money


def iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.isoformat().replace("+00:00", "Z")


def image(value: Any) -> dict[str, Any] | None:
    if value is None:
        return None
    if isinstance(value, dict):
        return {
            "url": value["url"],
            "alt": value.get("alt", ""),
            "width": value["width"],
            "height": value["height"],
        }
    return {"url": value.url, "alt": value.alt, "width": value.width, "height": value.height}


def paginated(items: list[Any], page: int, page_size: int, total_items: int) -> dict[str, Any]:
    total_pages = (total_items + page_size - 1) // page_size if total_items else 0
    return {
        "items": items,
        "page": page,
        "pageSize": page_size,
        "totalItems": total_items,
        "totalPages": total_pages,
    }


def present_store(store: Any) -> dict[str, Any]:
    currency = store.currency
    return {
        "name": store.name,
        "tagline": store.tagline,
        "currency": currency,
        "locale": store.locale,
        "supportEmail": store.support_email,
        "taxRateBps": store.tax_rate_bps,
        "taxLabel": store.tax_label,
        "maxQuantityPerLine": store.max_quantity_per_line,
        "freeShippingThreshold": (
            money(store.free_shipping_threshold_amount, currency)
            if store.free_shipping_threshold_amount is not None
            else None
        ),
        "shippingMethods": [
            {
                "id": method.external_id,
                "label": method.label,
                "description": method.description,
                "price": money(method.price_amount, currency),
                "freeOverThreshold": method.free_over_threshold,
                "estimatedDays": {"min": method.estimated_min_days, "max": method.estimated_max_days},
            }
            for method in store.shipping_methods.all()
            if method.is_active
        ],
        "paymentMethods": [
            {
                "id": method.external_id,
                "label": method.label,
                "description": method.description,
                "enabled": method.enabled,
            }
            for method in store.payment_methods.all()
        ],
        "countries": [{"code": country.code, "name": country.name} for country in store.countries.all()],
    }


_MISSING = object()


def present_category(category: Any, product_count: int) -> dict[str, Any]:
    return {
        "id": category.public_id,
        "slug": category.slug,
        "name": category.name,
        "description": category.description,
        "image": image(category.image),
        "productCount": product_count,
    }


def product_stock_status(variants: list[Any]) -> str:
    statuses = {variant.stock_status for variant in variants}
    if "in_stock" in statuses:
        return "in_stock"
    if "low_stock" in statuses:
        return "low_stock"
    return "out_of_stock"


def present_variant(variant: Any, currency: str) -> dict[str, Any]:
    return {
        "id": variant.public_id,
        "sku": variant.sku,
        "title": variant.title,
        "options": variant.options,
        "price": money(variant.price_amount, currency),
        "compareAtPrice": (
            money(variant.compare_at_amount, currency) if variant.compare_at_amount is not None else None
        ),
        "stockStatus": variant.stock_status,
        "availableQuantity": variant.available_quantity,
    }


def present_product_summary(product: Any, currency: str, images: Any = _MISSING) -> dict[str, Any]:
    if images is _MISSING:
        images = list(product.images.all())[:2]
    return {
        "id": product.public_id,
        "slug": product.slug,
        "name": product.name,
        "subtitle": product.subtitle,
        "category": {"slug": product.category.slug, "name": product.category.name},
        "price": money(product.price_amount, currency),
        "compareAtPrice": (
            money(product.compare_at_amount, currency) if product.compare_at_amount is not None else None
        ),
        "images": [image(item) for item in images],
        "badges": product.badges,
        "stockStatus": product_stock_status(list(product.variants.all())),
        "swatches": product.swatches,
    }


def present_product(product: Any, currency: str) -> dict[str, Any]:
    result = present_product_summary(product, currency, images=list(product.images.all()))
    variants = list(product.variants.all())
    default_variant_id = product.default_variant_id
    if not any(variant.public_id == default_variant_id for variant in variants) and variants:
        default_variant_id = variants[0].public_id
    result.update(
        {
            "description": product.description,
            "details": product.details,
            "options": product.options,
            "variants": [present_variant(variant, currency) for variant in variants],
            "defaultVariantId": default_variant_id,
            "createdAt": iso(product.listed_at),
        }
    )
    return result


def present_facets(
    categories: list[dict[str, Any]],
    colors: list[dict[str, Any]],
    sizes: list[dict[str, Any]],
    price_range: tuple[int, int] | None,
    currency: str,
) -> dict[str, Any]:
    return {
        "categories": categories,
        "colors": colors,
        "sizes": sizes,
        "price": (
            {"min": money(price_range[0], currency), "max": money(price_range[1], currency)}
            if price_range is not None
            else None
        ),
    }


def present_customer(account: Any) -> dict[str, Any]:
    return {
        "id": account.public_id,
        "email": account.email,
        "firstName": account.first_name,
        "lastName": account.last_name,
        "createdAt": iso(account.created_at),
    }


def present_cart_line(line: Any, store: Any) -> dict[str, Any]:
    currency = store.currency
    variant = line.variant
    product = variant.product
    first_image = next(iter(product.images.all()), None)
    unit_price = variant.price_amount
    return {
        "id": line.public_id,
        "variantId": variant.public_id,
        "productSlug": product.slug,
        "productName": product.name,
        "variantTitle": variant.title,
        "image": image(first_image),
        "unitPrice": money(unit_price, currency),
        "compareAtUnitPrice": (
            money(variant.compare_at_amount, currency) if variant.compare_at_amount is not None else None
        ),
        "quantity": line.quantity,
        "lineTotal": money(unit_price * line.quantity, currency),
        "maxQuantity": min(variant.available_quantity, store.max_quantity_per_line),
        "stockStatus": variant.stock_status,
    }


def free_shipping_remaining(store: Any, subtotal: int) -> dict[str, Any] | None:
    if store.free_shipping_threshold_amount is None:
        return None
    return money(max(0, store.free_shipping_threshold_amount - subtotal), store.currency)


def present_cart(cart: Any, store: Any) -> dict[str, Any]:
    currency = store.currency
    if cart is None:
        return {
            "id": None,
            "lines": [],
            "itemCount": 0,
            "subtotal": money(0, currency),
            "freeShippingRemaining": free_shipping_remaining(store, 0),
            "updatedAt": None,
        }
    lines = list(
        cart.lines.select_related("variant__variant", "variant__product__product", "variant__product__category")
        .prefetch_related("variant__product__images")
        .order_by("id")
    )
    presented = [present_cart_line(line, store) for line in lines]
    subtotal = sum(line["lineTotal"]["amount"] for line in presented)
    return {
        "id": cart.public_id,
        "lines": presented,
        "itemCount": sum(line.quantity for line in lines),
        "subtotal": money(subtotal, currency),
        "freeShippingRemaining": free_shipping_remaining(store, subtotal),
        "updatedAt": iso(cart.updated_at),
    }


# Canonical app.Order status -> contract order status.
ORDER_STATUS = {
    "PENDING": "placed",
    "CONFIRMED": "placed",
    "PROCESSING": "processing",
    "SHIPPED": "shipped",
    "DELIVERED": "delivered",
    "RETURNED": "delivered",
    "REFUNDED": "delivered",
    "CANCELLED": "cancelled",
}
PAYMENT_STATUS = {"PAID": "paid", "REFUNDED": "refunded", "PARTIALLY_REFUNDED": "refunded"}


def order_status(order: Any) -> str:
    return ORDER_STATUS.get(order.status, "placed")


def payment_status(order: Any) -> str:
    payments = list(order.payment_set.all())
    if not payments:
        return "pending"
    return PAYMENT_STATUS.get(payments[0].status, "pending")


def _order_items(order: Any) -> list[Any]:
    items = list(order.orderitem_set.all())
    return sorted(items, key=lambda item: ((item.metadata or {}).get("position", 0), item.id))


def present_order_line(item: Any, currency: str) -> dict[str, Any]:
    from storefront.money import to_minor

    meta = item.metadata or {}
    return {
        "id": meta.get("publicId") or f"oline_{item.id}",
        "productSlug": meta.get("productSlug") or "item",
        "productName": item.product_name,
        "variantTitle": meta.get("variantTitle") or item.product_name,
        "sku": item.sku or meta.get("variantId") or f"item-{item.id}",
        "image": image(meta.get("image")),
        "unitPrice": money(to_minor(item.unit_price), currency),
        "quantity": item.quantity,
        "lineTotal": money(to_minor(item.total_amount), currency),
    }


def present_order(sf_order: Any, store: Any) -> dict[str, Any]:
    from storefront.money import to_minor

    order = sf_order.order
    currency = order.currency or store.currency
    return {
        "id": sf_order.public_id,
        "number": sf_order.number,
        "status": order_status(order),
        "paymentStatus": payment_status(order),
        "placedAt": iso(sf_order.placed_at),
        "email": sf_order.email,
        "phone": sf_order.phone,
        "shippingAddress": sf_order.shipping_address,
        "shippingMethod": {
            "id": sf_order.shipping_method_id,
            "label": sf_order.shipping_method_label,
            "price": money(sf_order.shipping_method_price_amount, currency),
        },
        "paymentMethod": {"id": sf_order.payment_method_id, "label": sf_order.payment_method_label},
        "lines": [present_order_line(item, currency) for item in _order_items(order)],
        "subtotal": money(to_minor(order.subtotal), currency),
        "shipping": money(to_minor(order.shipping_amount), currency),
        "tax": money(to_minor(order.tax_amount), currency),
        "total": money(to_minor(order.total_amount), currency),
        "note": sf_order.note,
    }


def present_order_summary(sf_order: Any, store: Any) -> dict[str, Any]:
    from storefront.money import to_minor

    order = sf_order.order
    currency = order.currency or store.currency
    items = _order_items(order)
    images = [image((item.metadata or {}).get("image")) for item in items if (item.metadata or {}).get("image")]
    return {
        "number": sf_order.number,
        "status": order_status(order),
        "placedAt": iso(sf_order.placed_at),
        "itemCount": sum(item.quantity for item in items),
        "total": money(to_minor(order.total_amount), currency),
        "previewImages": images[:3],
    }
