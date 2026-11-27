"""Build exact camelCase response bodies for the storefront contract."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Iterable

from storefront.models import Cart, CartLine, Category, Customer, Order, OrderLine, Product, Variant

_MISSING = object()


def money(amount: int, currency: str) -> dict[str, Any]:
    return {"amount": int(amount), "currency": currency}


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
    return {
        "url": value.url,
        "alt": value.alt,
        "width": value.width,
        "height": value.height,
    }


def product_stock_status(product: Product, variants: Iterable[Variant] | object = _MISSING) -> str:
    if variants is _MISSING:
        variants = product.variants.all()
    statuses = [variant.stock_status for variant in variants]
    if "in_stock" in statuses:
        return "in_stock"
    if "low_stock" in statuses:
        return "low_stock"
    return "out_of_stock"


def present_store(store: Any) -> dict[str, Any]:
    return {
        "name": store.name,
        "tagline": store.tagline,
        "currency": store.currency,
        "locale": store.locale,
        "supportEmail": store.support_email,
        "taxRateBps": store.tax_rate_bps,
        "taxLabel": store.tax_label,
        "maxQuantityPerLine": store.max_quantity_per_line,
        "freeShippingThreshold": (
            money(store.free_shipping_threshold_amount, store.currency)
            if store.free_shipping_threshold_amount is not None
            else None
        ),
        "shippingMethods": [
            {
                "id": method.external_id,
                "label": method.label,
                "description": method.description,
                "price": money(method.price_amount, store.currency),
                "freeOverThreshold": method.free_over_threshold,
                "estimatedDays": {
                    "min": method.estimated_min_days,
                    "max": method.estimated_max_days,
                },
            }
            for method in store.shipping_methods.all()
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
        "countries": [
            {"code": country.code, "name": country.name} for country in store.countries.all()
        ],
    }


def present_category(category: Category, product_count: int) -> dict[str, Any]:
    return {
        "id": category.public_id,
        "slug": category.slug,
        "name": category.name,
        "description": category.description,
        "image": image(category.image),
        "productCount": product_count,
    }


def present_variant(variant: Variant, currency: str) -> dict[str, Any]:
    return {
        "id": variant.public_id,
        "sku": variant.sku,
        "title": variant.title,
        "options": variant.options,
        "price": money(variant.price_amount, currency),
        "compareAtPrice": (
            money(variant.compare_at_amount, currency)
            if variant.compare_at_amount is not None
            else None
        ),
        "stockStatus": variant.stock_status,
        "availableQuantity": variant.available_quantity,
    }


def present_product_summary(product: Product, currency: str, images: Any = _MISSING) -> dict[str, Any]:
    if images is _MISSING:
        images = list(product.images.all())[:2]
    variants = product.variants.all()
    return {
        "id": product.public_id,
        "slug": product.slug,
        "name": product.name,
        "subtitle": product.subtitle,
        "category": {"slug": product.category.slug, "name": product.category.name},
        "price": money(product.price_amount, currency),
        "compareAtPrice": (
            money(product.compare_at_amount, currency)
            if product.compare_at_amount is not None
            else None
        ),
        "images": [image(item) for item in images],
        "badges": product.badges,
        "stockStatus": product_stock_status(product, variants),
        "swatches": product.swatches,
    }


def present_product(product: Product, currency: str) -> dict[str, Any]:
    result = present_product_summary(product, currency, images=list(product.images.all()))
    result.update(
        {
            "description": product.description,
            "details": product.details,
            "options": product.options,
            "variants": [present_variant(variant, currency) for variant in product.variants.all()],
            "defaultVariantId": product.default_variant_id,
            "createdAt": iso(product.created_at),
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


def paginated(items: list[Any], page: int, page_size: int, total_items: int) -> dict[str, Any]:
    total_pages = (total_items + page_size - 1) // page_size if total_items else 0
    return {
        "items": items,
        "page": page,
        "pageSize": page_size,
        "totalItems": total_items,
        "totalPages": total_pages,
    }


def present_customer(customer: Customer) -> dict[str, Any]:
    return {
        "id": customer.public_id,
        "email": customer.email,
        "firstName": customer.first_name,
        "lastName": customer.last_name,
        "createdAt": iso(customer.created_at),
    }


def present_cart_line(line: CartLine, currency: str) -> dict[str, Any]:
    variant = line.variant
    product = variant.product
    first_image = product.images.first()
    max_quantity = min(variant.available_quantity, _max_quantity_per_line())
    return {
        "id": line.public_id,
        "variantId": variant.public_id,
        "productSlug": product.slug,
        "productName": product.name,
        "variantTitle": variant.title,
        "image": image(first_image),
        "unitPrice": money(variant.price_amount, currency),
        "compareAtUnitPrice": (
            money(variant.compare_at_amount, currency) if variant.compare_at_amount is not None else None
        ),
        "quantity": line.quantity,
        "lineTotal": money(variant.price_amount * line.quantity, currency),
        "maxQuantity": max_quantity,
        "stockStatus": variant.stock_status,
    }


def present_cart(cart: Cart | None, currency: str) -> dict[str, Any]:
    from storefront.services.pricing import free_shipping_remaining

    if cart is None:
        return {
            "id": None,
            "lines": [],
            "itemCount": 0,
            "subtotal": money(0, currency),
            "freeShippingRemaining": free_shipping_remaining(0, currency),
            "updatedAt": None,
        }

    lines = list(cart.lines.select_related("variant__product").all())
    presented = [present_cart_line(line, currency) for line in lines]
    subtotal = sum(line["lineTotal"]["amount"] for line in presented)
    return {
        "id": cart.public_id,
        "lines": presented,
        "itemCount": sum(line.quantity for line in lines),
        "subtotal": money(subtotal, currency),
        "freeShippingRemaining": free_shipping_remaining(subtotal, currency),
        "updatedAt": iso(cart.updated_at),
    }


def _max_quantity_per_line() -> int:
    from storefront.services.pricing import get_store

    return get_store().max_quantity_per_line


def present_order_line(line: OrderLine, currency: str) -> dict[str, Any]:
    return {
        "id": line.public_id,
        "productSlug": line.product_slug,
        "productName": line.product_name,
        "variantTitle": line.variant_title,
        "sku": line.sku,
        "image": image(line.image),
        "unitPrice": money(line.unit_price_amount, currency),
        "quantity": line.quantity,
        "lineTotal": money(line.line_total_amount, currency),
    }


def present_order(order: Order, currency: str) -> dict[str, Any]:
    return {
        "id": order.public_id,
        "number": order.number,
        "status": order.status,
        "paymentStatus": order.payment_status,
        "placedAt": iso(order.placed_at),
        "email": order.email,
        "phone": order.phone,
        "shippingAddress": order.shipping_address,
        "shippingMethod": {
            "id": order.shipping_method_id,
            "label": order.shipping_method_label,
            "price": money(order.shipping_method_price_amount, currency),
        },
        "paymentMethod": {
            "id": order.payment_method_id,
            "label": order.payment_method_label,
        },
        "lines": [present_order_line(line, currency) for line in order.lines.all()],
        "subtotal": money(order.subtotal_amount, currency),
        "shipping": money(order.shipping_amount, currency),
        "tax": money(order.tax_amount, currency),
        "total": money(order.total_amount, currency),
        "note": order.note,
    }


def present_order_summary(order: Order, currency: str) -> dict[str, Any]:
    lines = list(order.lines.all())
    return {
        "number": order.number,
        "status": order.status,
        "placedAt": iso(order.placed_at),
        "itemCount": sum(line.quantity for line in lines),
        "total": money(order.total_amount, currency),
        "previewImages": [image(line.image) for line in lines if line.image][:3],
    }
