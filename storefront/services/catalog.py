"""Catalog queries for the storefront contract (filters, facets, sorting, related, suggest).

Semantics mirror the storefront mock backend. Filtering and facet counting run in Python over the
published catalog of one business, which is fine for catalogs of a few thousand products.
"""

from __future__ import annotations

import re
from typing import Any

from django.db.models import Count, Prefetch

from storefront.errors import StorefrontError
from storefront.models import Category, StorefrontProduct, StorefrontSettings, StorefrontVariant
from storefront.money import money
from storefront.presenters import (
    image,
    paginated,
    present_category,
    present_facets,
    present_product,
    present_product_summary,
    product_stock_status,
)

SORTS = {"featured", "newest", "price-asc", "price-desc", "name-asc"}
COLLECTIONS = {"featured", "new", "sale"}
SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def published_products(store: StorefrontSettings):
    """Published products of the store's business whose canonical product is ACTIVE and has variants."""
    return (
        StorefrontProduct.objects.filter(
            business_id=store.business_id, is_published=True, product__status="ACTIVE"
        )
        .annotate(variant_count=Count("variants"))
        .filter(variant_count__gt=0)
        .select_related("product", "category")
        .prefetch_related(
            "images",
            Prefetch(
                "variants",
                queryset=StorefrontVariant.objects.select_related("variant", "product__product").order_by(
                    "position", "id"
                ),
            ),
        )
        .order_by("position", "id")
    )


def _strict_int(value: str | None) -> int | None:
    if value is None or not re.fullmatch(r"\d+", value):
        return None
    return int(value)


def _values(params: Any, key: str) -> list[str]:
    getlist = getattr(params, "getlist", None)
    if getlist:
        return list(getlist(key))
    value = params.get(key)
    return [] if value is None else [value]


def _stock_status(product: StorefrontProduct) -> str:
    return product_stock_status(list(product.variants.all()))


def _option_values(product: StorefrontProduct, name: str) -> list[Any]:
    for option in product.options or []:
        if option.get("name") == name:
            return list(option.get("values", []))
    return []


def _matches(product: StorefrontProduct, filters: dict[str, Any], skip: str | None = None) -> bool:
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
    if collection == "featured" and not {"bestseller", "new"}.intersection(product.badges):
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
    if params.get("page") is not None:
        page = _strict_int(params.get("page"))
        if page is None or page < 1:
            fields["page"] = ["Must be an integer ≥ 1."]
            page = 1

    page_size = 24
    if params.get("pageSize") is not None:
        page_size = _strict_int(params.get("pageSize"))
        if page_size is None or not 1 <= page_size <= 48:
            fields["pageSize"] = ["Must be between 1 and 48."]
            page_size = 24

    sort = params.get("sort", "featured")
    if sort not in SORTS:
        fields["sort"] = ["Unknown sort."]
        sort = "featured"

    min_price = _strict_int(params.get("minPrice"))
    if params.get("minPrice") is not None and min_price is None:
        fields["minPrice"] = ["Must be a whole number ≥ 0."]
    max_price = _strict_int(params.get("maxPrice"))
    if params.get("maxPrice") is not None and max_price is None:
        fields["maxPrice"] = ["Must be a whole number ≥ 0."]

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


def list_categories_payload(store: StorefrontSettings) -> dict[str, Any]:
    counts: dict[int, int] = {}
    for product in published_products(store):
        counts[product.category_id] = counts.get(product.category_id, 0) + 1
    categories = Category.objects.filter(business_id=store.business_id)
    return {"items": [present_category(category, counts.get(category.id, 0)) for category in categories]}


def list_products_payload(store: StorefrontSettings, params: Any) -> dict[str, Any]:
    filters = _parse_product_query(params)
    currency = store.currency
    products = list(published_products(store))
    categories = list(Category.objects.filter(business_id=store.business_id))

    facet_categories = []
    for category in categories:
        count = sum(
            1
            for product in products
            if product.category_id == category.id and _matches(product, filters, skip="category")
        )
        if count:
            facet_categories.append({"slug": category.slug, "name": category.name, "count": count})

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

    price_candidates = [product.price_amount for product in products if _matches(product, filters, skip="price")]
    price_range = (min(price_candidates), max(price_candidates)) if price_candidates else None

    filtered = [product for product in products if _matches(product, filters)]
    sort = filters["sort"]
    if sort == "price-asc":
        filtered.sort(key=lambda product: (product.price_amount, product.name))
    elif sort == "price-desc":
        filtered.sort(key=lambda product: (-product.price_amount, product.name))
    elif sort == "newest":
        filtered.sort(key=lambda product: (-product.listed_at.timestamp(), product.name))
    elif sort == "name-asc":
        filtered.sort(key=lambda product: product.name)

    page, page_size = filters["page"], filters["pageSize"]
    start = (page - 1) * page_size
    items = [present_product_summary(product, currency) for product in filtered[start : start + page_size]]
    return {
        **paginated(items, page, page_size, len(filtered)),
        "facets": present_facets(
            facet_categories,
            list(color_counts.values()),
            [{"label": label, "count": count} for label, count in size_counts.items()],
            price_range,
            currency,
        ),
    }


def get_product_payload(store: StorefrontSettings, slug: str) -> dict[str, Any]:
    product = published_products(store).filter(slug=slug).first()
    if product is None:
        raise StorefrontError(404, "NOT_FOUND", "Product not found.")
    return present_product(product, store.currency)


def get_related_payload(store: StorefrontSettings, slug: str, limit_raw: str | None) -> dict[str, Any]:
    products = list(published_products(store))
    target = next((product for product in products if product.slug == slug), None)
    if target is None:
        raise StorefrontError(404, "NOT_FOUND", "Product not found.")

    limit = 4
    if limit_raw is not None:
        parsed = _strict_int(limit_raw)
        if parsed is None or not 1 <= parsed <= 12:
            raise StorefrontError(
                400, "VALIDATION_FAILED", "Invalid limit.", {"limit": ["Limit must be between 1 and 12."]}
            )
        limit = parsed

    groups: list[list[StorefrontProduct]] = [[], [], [], []]
    for product in products:
        if product.slug == slug:
            continue
        same_category = product.category_id == target.category_id
        in_stock = _stock_status(product) != "out_of_stock"
        index = (0 if same_category else 1) if in_stock else (2 if same_category else 3)
        groups[index].append(product)

    ordered = [product for group in groups for product in group]
    return {"items": [present_product_summary(product, store.currency) for product in ordered[:limit]]}


def suggest_payload(store: StorefrontSettings, query_raw: str | None) -> dict[str, Any]:
    query = (query_raw or "").strip()
    if len(query) < 2:
        return {"query": query, "products": [], "categories": []}

    query_lower = query.lower()
    product_matches = [
        product
        for product in published_products(store)
        if query_lower in product.name.lower() or query_lower in product.subtitle.lower()
    ][:5]
    category_matches = [
        category
        for category in Category.objects.filter(business_id=store.business_id)
        if query_lower in category.name.lower()
    ][:3]
    currency = store.currency
    return {
        "query": query,
        "products": [
            {
                "slug": product.slug,
                "name": product.name,
                "image": image(next(iter(product.images.all()), None)),
                "price": money(product.price_amount, currency),
            }
            for product in product_matches
        ],
        "categories": [{"slug": category.slug, "name": category.name} for category in category_matches],
    }
