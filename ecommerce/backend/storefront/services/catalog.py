"""Catalog queries that mirror the storefront's mock backend semantics."""

from __future__ import annotations

import re
from typing import Any

from django.core.validators import validate_email
from django.core.exceptions import ValidationError as DjangoValidationError

from storefront.errors import StorefrontError
from storefront.models import Category, NewsletterSubscriber, Product
from storefront.presenters import (
    image,
    money,
    paginated,
    present_category,
    present_facets,
    present_product,
    present_product_summary,
    present_store,
)
from storefront.services.pricing import get_store

SORTS = {"featured", "newest", "price-asc", "price-desc", "name-asc"}
COLLECTIONS = {"featured", "new", "sale"}
SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def _strict_int(value: str | None) -> int | None:
    if value is None or not re.fullmatch(r"\d+", value):
        return None
    try:
        return int(value)
    except ValueError:
        return None


def _values(params: Any, key: str) -> list[str]:
    getlist = getattr(params, "getlist", None)
    if getlist:
        return list(getlist(key))
    value = params.get(key)
    return [] if value is None else [value]


def get_store_payload() -> dict[str, Any]:
    return present_store(get_store())


def get_home_payload() -> dict[str, Any]:
    from storefront.models import HomeContent

    return HomeContent.objects.get(singleton=1).content


def list_categories_payload() -> dict[str, Any]:
    categories = Category.objects.all()
    items = [
        present_category(category, Product.objects.filter(category=category, is_active=True).count())
        for category in categories
    ]
    return {"items": items}


def _product_queryset():
    return (
        Product.objects.filter(is_active=True)
        .select_related("category")
        .prefetch_related("images", "variants")
    )


def _stock_status(product: Product) -> str:
    if any(variant.stock_status == "in_stock" for variant in product.variants.all()):
        return "in_stock"
    if any(variant.stock_status == "low_stock" for variant in product.variants.all()):
        return "low_stock"
    return "out_of_stock"


def _option_values(product: Product, name: str) -> list[Any]:
    for option in product.options:
        if option.get("name") == name:
            return list(option.get("values", []))
    return []


def _matches(product: Product, filters: dict[str, Any], skip: str | None = None) -> bool:
    if skip != "category" and filters["category"] and product.category.slug != filters["category"]:
        return False

    if skip != "color" and filters["colors"]:
        labels = {value.get("label") for value in _option_values(product, "Color")}
        if not labels.intersection(filters["colors"]):
            return False

    if skip != "size" and filters["sizes"]:
        labels = {value.get("label") for value in _option_values(product, "Size")}
        if not labels.intersection(filters["sizes"]):
            return False

    if skip != "price":
        if filters["minPrice"] is not None and product.price_amount < filters["minPrice"]:
            return False
        if filters["maxPrice"] is not None and product.price_amount > filters["maxPrice"]:
            return False

    collection = filters["collection"]
    if collection == "featured" and not (
        {"bestseller", "new"}.intersection(product.badges)
    ):
        return False
    if collection == "new" and "new" not in product.badges:
        return False
    if collection == "sale" and product.compare_at_amount is None:
        return False

    if filters["inStock"] and _stock_status(product) == "out_of_stock":
        return False

    query = filters["q"]
    if query:
        query_lower = query.lower()
        haystack = [
            product.name,
            product.subtitle,
            product.category.name,
            *product.description,
            *[str(value.get("label", "")) for option in product.options for value in option.get("values", [])],
        ]
        if not any(query_lower in str(item).lower() for item in haystack):
            return False

    return True


def _parse_product_query(params: Any) -> dict[str, Any]:
    fields: dict[str, list[str]] = {}

    page = 1
    page_raw = params.get("page")
    if page_raw is not None:
        page = _strict_int(page_raw)
        if page is None or page < 1:
            fields["page"] = ["Must be an integer ≥ 1."]
            page = 1

    page_size = 24
    page_size_raw = params.get("pageSize")
    if page_size_raw is not None:
        page_size = _strict_int(page_size_raw)
        if page_size is None or not 1 <= page_size <= 48:
            fields["pageSize"] = ["Must be between 1 and 48."]
            page_size = 24

    sort = params.get("sort", "featured")
    if sort not in SORTS:
        fields["sort"] = ["Unknown sort."]
        sort = "featured"

    min_price = _strict_int(params.get("minPrice"))
    if params.get("minPrice") is not None and (min_price is None or min_price < 0):
        fields["minPrice"] = ["Must be a whole number ≥ 0."]
        min_price = None

    max_price = _strict_int(params.get("maxPrice"))
    if params.get("maxPrice") is not None and (max_price is None or max_price < 0):
        fields["maxPrice"] = ["Must be a whole number ≥ 0."]
        max_price = None

    category = params.get("category")
    if category is not None and not SLUG_RE.fullmatch(category):
        fields["category"] = ["Invalid category slug."]

    collection = params.get("collection")
    if collection is not None and collection not in COLLECTIONS:
        fields["collection"] = ["Must be featured, new, or sale."]

    in_stock = False
    if params.get("inStock") is not None:
        if params.get("inStock") != "true":
            fields["inStock"] = ["Must be true."]
        else:
            in_stock = True

    query = (params.get("q") or "").strip()
    if len(query) > 100:
        fields["q"] = ["Must be at most 100 characters."]

    if fields:
        raise StorefrontError(400, "VALIDATION_FAILED", "Some fields are not valid.", fields)

    return {
        "page": page,
        "pageSize": page_size,
        "sort": sort,
        "category": category,
        "collection": collection,
        "colors": _values(params, "color"),
        "sizes": _values(params, "size"),
        "minPrice": min_price,
        "maxPrice": max_price,
        "inStock": in_stock,
        "q": query,
    }


def list_products_payload(params: Any) -> dict[str, Any]:
    from math import ceil

    filters = _parse_product_query(params)
    store = get_store()
    products = list(_product_queryset())
    categories = list(Category.objects.all())

    facet_categories = []
    for category in categories:
        count = sum(
            1
            for product in products
            if _matches(product, filters, skip="category") and product.category_id == category.id
        )
        if count:
            facet_categories.append(
                {"slug": category.slug, "name": category.name, "count": count}
            )

    color_counts: dict[str, dict[str, Any]] = {}
    for product in products:
        if not _matches(product, filters, skip="color"):
            continue
        for value in _option_values(product, "Color"):
            label = value.get("label")
            if not label:
                continue
            if label in color_counts:
                color_counts[label]["count"] += 1
            else:
                color_counts[label] = {"label": label, "swatch": value.get("swatch"), "count": 1}

    size_counts: dict[str, int] = {}
    for product in products:
        if not _matches(product, filters, skip="size"):
            continue
        for value in _option_values(product, "Size"):
            label = value.get("label")
            if label:
                size_counts[label] = size_counts.get(label, 0) + 1

    price_candidates = [
        product.price_amount for product in products if _matches(product, filters, skip="price")
    ]
    price_range = (
        (min(price_candidates), max(price_candidates)) if price_candidates else None
    )

    filtered = [product for product in products if _matches(product, filters)]
    sort = filters["sort"]
    if sort == "price-asc":
        filtered.sort(key=lambda product: (product.price_amount, product.name))
    elif sort == "price-desc":
        filtered.sort(key=lambda product: (-product.price_amount, product.name))
    elif sort == "newest":
        filtered.sort(key=lambda product: (-product.created_at.timestamp(), product.name))
    elif sort == "name-asc":
        filtered.sort(key=lambda product: product.name)

    total_items = len(filtered)
    page = filters["page"]
    page_size = filters["pageSize"]
    start = (page - 1) * page_size
    items = [
        present_product_summary(product, store.currency)
        for product in filtered[start : start + page_size]
    ]

    return {
        **paginated(items, page, page_size, total_items),
        "facets": present_facets(
            facet_categories,
            list(color_counts.values()),
            [{"label": label, "count": count} for label, count in size_counts.items()],
            price_range,
            store.currency,
        ),
    }


def get_product_payload(slug: str) -> dict[str, Any]:
    product = (
        Product.objects.filter(slug=slug, is_active=True)
        .select_related("category")
        .prefetch_related("images", "variants")
        .first()
    )
    if product is None:
        raise StorefrontError(404, "NOT_FOUND", "Product not found.")
    return present_product(product, get_store().currency)


def get_related_payload(slug: str, limit_raw: str | None) -> dict[str, Any]:
    products = list(_product_queryset())
    target = next((product for product in products if product.slug == slug), None)
    if target is None:
        raise StorefrontError(404, "NOT_FOUND", "Product not found.")

    limit = 4
    if limit_raw is not None:
        parsed = _strict_int(limit_raw)
        if parsed is None or not 1 <= parsed <= 12:
            raise StorefrontError(
                400,
                "VALIDATION_FAILED",
                "Invalid limit.",
                {"limit": ["Limit must be between 1 and 12."]},
            )
        limit = parsed

    others = [product for product in products if product.slug != slug]
    groups = [[], [], [], []]
    for product in others:
        same_category = product.category_id == target.category_id
        in_stock = _stock_status(product) != "out_of_stock"
        index = (0 if same_category else 1) if in_stock else (2 if same_category else 3)
        groups[index].append(product)

    ordered = [product for group in groups for product in group]
    currency = get_store().currency
    return {
        "items": [present_product_summary(product, currency) for product in ordered[:limit]]
    }


def suggest_payload(query_raw: str | None) -> dict[str, Any]:
    query = (query_raw or "").strip()
    if len(query) < 2:
        return {"query": query, "products": [], "categories": []}

    query_lower = query.lower()
    products = _product_queryset()
    product_matches = [
        product
        for product in products
        if query_lower in product.name.lower() or query_lower in product.subtitle.lower()
    ][:5]
    category_matches = [
        category for category in Category.objects.all() if query_lower in category.name.lower()
    ][:3]
    currency = get_store().currency
    return {
        "query": query,
        "products": [
            {
                "slug": product.slug,
                "name": product.name,
                "image": image(product.images.first()),
                "price": money(product.price_amount, currency),
            }
            for product in product_matches
        ],
        "categories": [
            {"slug": category.slug, "name": category.name} for category in category_matches
        ],
    }


def subscribe_payload(body: Any) -> dict[str, Any]:
    email = body.get("email") if isinstance(body, dict) else None
    try:
        validate_email(email)
    except (DjangoValidationError, TypeError):
        raise StorefrontError(
            400, "VALIDATION_FAILED", "Some fields are not valid.", {"email": ["Enter a valid email address."]}
        )
    NewsletterSubscriber.objects.get_or_create(email=str(email).lower())
    return {"status": "subscribed"}
