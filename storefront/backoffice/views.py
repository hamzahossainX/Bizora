"""Back office API views (``/storefront/<business>/v1/admin/...``).

Reads require a staff session; writes require the ``admin`` role. Optimistic concurrency uses
``expectedUpdatedAt`` (409 STALE_WRITE). Every write is recorded in ``app.DomainAudit``.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, time, timedelta
from typing import Any, Mapping
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.db import transaction
from django.db.models import Count, F, Prefetch, Q
from django.http import FileResponse
from django.utils import timezone
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from app import models as core
from app.domains.common import audit
from app.integrations.storefront.sync import (
    ORDER_STATUS_MAP,
    PAYMENT_STATUS_MAP,
    advance_order_status,
    apply_payment_status,
    refresh_intelligence,
)
from storefront.backoffice import auth as staff_auth
from storefront.backoffice.catalog import next_category_id, save_product
from storefront.backoffice.constants import ORDER_STATUS_TRANSITIONS, PAYMENT_STATUS_TRANSITIONS
from storefront.backoffice.media import media_image, media_usage, store_upload
from storefront.backoffice.presenters import (
    image_ref,
    present_admin_order,
    present_category,
    present_customer,
    present_customer_list_item,
    present_home,
    present_inventory_row,
    present_media,
    present_meta,
    present_newsletter_subscriber,
    present_order_list_item,
    present_product,
    present_product_list_item,
    present_settings,
    present_staff,
)
from storefront.backoffice.serializers import (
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
from storefront.errors import StorefrontError
from storefront.models import (
    Category,
    CustomerAccount,
    HomeContent,
    NewsletterSubscriber,
    PaymentMethod,
    ShippingMethod,
    StorefrontMedia,
    StorefrontOrder,
    StorefrontOrderEvent,
    StorefrontProduct,
    StorefrontSettings,
    StorefrontVariant,
)
from storefront.money import money, to_minor
from storefront.presenters import iso, order_status, payment_status, product_stock_status
from storefront.services.catalog_sync import sync_product_inventory
from storefront.views.base import StorefrontAPIView

STALE_MESSAGE = "Someone else changed this while you were editing. Review the latest version."


# -- helpers --------------------------------------------------------------------------------------


def query_one(params: Mapping[str, Any], key: str) -> str | None:
    value = params.get(key)
    return None if value is None else str(value)


def _positive_int(value: str | None, default: int, maximum: int | None = None) -> int:
    if value is None or not value.isdigit():
        return default
    parsed = max(1, int(value))
    return min(parsed, maximum) if maximum is not None else parsed


def paginate(items: list[Any], params: Mapping[str, Any]) -> dict[str, Any]:
    page = _positive_int(query_one(params, "page"), 1)
    page_size = _positive_int(query_one(params, "pageSize"), 25, maximum=100)
    offset = (page - 1) * page_size
    total = len(items)
    return {
        "items": items[offset : offset + page_size],
        "page": page,
        "pageSize": page_size,
        "totalItems": total,
        "totalPages": (total + page_size - 1) // page_size or 1,
    }


def check_stale(expected: str | None, current_at: str | None, current: Any) -> None:
    if expected and current_at and expected != current_at:
        raise StorefrontError(409, "STALE_WRITE", STALE_MESSAGE, details={"current": current})


def not_found(what: str) -> StorefrontError:
    return StorefrontError(404, "NOT_FOUND", f"{what} not found.")


def validated(serializer_class, data: Any) -> dict[str, Any]:
    serializer = serializer_class(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


class BackofficeView(StorefrontAPIView):
    authentication_classes = [staff_auth.BackofficeAuthentication]

    def record(self, staff: staff_auth.StaffPrincipal, action: str, obj: Any, **evidence: Any) -> None:
        audit(self.business, staff.user, f"storefront.{action}", obj, {"source": "storefront_admin", **evidence})

    # Querysets -----------------------------------------------------------------------------------

    def products(self):
        return (
            StorefrontProduct.objects.filter(business_id=self.store.business_id)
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
        )

    def product(self, product_id: str) -> StorefrontProduct:
        product = self.products().filter(public_id=product_id).first()
        if product is None:
            raise not_found("Product")
        return product

    def orders(self):
        return (
            StorefrontOrder.objects.filter(business_id=self.store.business_id)
            .select_related("order", "account")
            .prefetch_related("order__orderitem_set", "order__payment_set", "events")
        )

    def order(self, number: str) -> StorefrontOrder:
        order = self.orders().filter(number=number).first()
        if order is None:
            raise not_found("Order")
        return order

    def settings_store(self) -> StorefrontSettings:
        return StorefrontSettings.objects.prefetch_related("shipping_methods", "payment_methods", "countries").get(
            pk=self.store.pk
        )

    def local_zone(self):
        try:
            return ZoneInfo(self.business.timezone or settings.TIME_ZONE)
        except (ZoneInfoNotFoundError, ValueError):
            return ZoneInfo("UTC")


# -- auth & meta ----------------------------------------------------------------------------------


class SignInView(BackofficeView):
    auth_throttled = True

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        email, password = data.get("email"), data.get("password")
        if not isinstance(email, str) or not email.strip() or not isinstance(password, str) or not password:
            raise StorefrontError(
                400,
                "VALIDATION_FAILED",
                "Validation failed.",
                {name: ["This field is required."] for name, value in (("email", email), ("password", password)) if not value},
            )
        staff, token = staff_auth.sign_in(self.store, email, password)
        response = Response({"staff": present_staff(staff)})
        staff_auth.set_session_cookie(response, token)
        return response


class SignOutView(BackofficeView):
    def post(self, request):
        staff_auth.sign_out(request.COOKIES.get(settings.STOREFRONT["ADMIN_SESSION_COOKIE"]))
        response = Response(status=204)
        staff_auth.clear_session_cookie(response)
        return response


class MeView(BackofficeView):
    def get(self, request):
        return Response({"staff": present_staff(staff_auth.require_staff(request))})


class MetaView(BackofficeView):
    def get(self, request):
        staff_auth.require_staff(request)
        return Response(present_meta())


# -- dashboard ------------------------------------------------------------------------------------


class DashboardView(BackofficeView):
    def get(self, request):
        staff_auth.require_staff(request)
        currency = self.store.currency
        range_param = query_one(request.query_params, "range") or "30d"
        days = {"7d": 7, "30d": 30, "90d": 90}.get(range_param)
        if days is None:
            raise StorefrontError(400, "VALIDATION_FAILED", "Invalid range parameter.", {"range": ["Use 7d, 30d or 90d."]})

        zone = self.local_zone()
        today = timezone.now().astimezone(zone).date()
        dates = [today - timedelta(days=offset) for offset in range(days - 1, -1, -1)]
        start = datetime.combine(dates[0], time.min, tzinfo=zone)
        end = datetime.combine(today + timedelta(days=1), time.min, tzinfo=zone)
        series = {d.isoformat(): {"date": d.isoformat(), "revenue": money(0, currency), "orders": 0} for d in dates}

        products_by_slug = {product.slug: product for product in self.products()}
        sales: dict[str, dict[str, Any]] = {}
        revenue = 0
        count = 0
        for sf_order in self.orders().filter(placed_at__gte=start, placed_at__lt=end).order_by("placed_at", "id"):
            if order_status(sf_order.order) == "cancelled":
                continue
            total = to_minor(sf_order.order.total_amount)
            revenue += total
            count += 1
            point = series.get(timezone.localtime(sf_order.placed_at, zone).date().isoformat())
            if point is not None:
                point["revenue"]["amount"] += total
                point["orders"] += 1
            for item in sf_order.order.orderitem_set.all():
                slug = (item.metadata or {}).get("productSlug") or item.product_name
                product = products_by_slug.get(slug)
                entry = sales.setdefault(
                    slug,
                    {
                        "productId": product.public_id if product else slug,
                        "slug": slug,
                        "name": product.name if product else item.product_name,
                        "image": image_ref(next(iter(product.images.all()), None), self.store.business_id)
                        if product
                        else None,
                        "unitsSold": 0,
                        "revenue": 0,
                    },
                )
                entry["unitsSold"] += item.quantity
                entry["revenue"] += to_minor(item.total_amount)
        top = sorted(sales.values(), key=lambda entry: entry["revenue"], reverse=True)[:5]
        for entry in top:
            entry["revenue"] = money(entry["revenue"], currency)

        low_stock_rows = []
        low_count = out_count = 0
        for product in self.products():
            if not product.is_active:
                continue
            first_image = image_ref(next(iter(product.images.all()), None), self.store.business_id)
            for variant in product.variants.all():
                status = variant.stock_status
                low_count += status == "low_stock"
                out_count += status == "out_of_stock"
                if variant.available_quantity <= 5:
                    low_stock_rows.append(present_inventory_row(variant, first_image))
        low_stock_rows.sort(key=lambda row: row["availableQuantity"])

        return Response(
            {
                "range": range_param,
                "from": dates[0].isoformat(),
                "to": dates[-1].isoformat(),
                "revenue": money(revenue, currency),
                "orderCount": count,
                "averageOrderValue": money(round(revenue / count) if count else 0, currency),
                "newCustomers": CustomerAccount.objects.filter(
                    business_id=self.store.business_id, created_at__gte=start, created_at__lt=end
                ).count(),
                "lowStockCount": low_count,
                "outOfStockCount": out_count,
                "series": list(series.values()),
                "topProducts": top,
                "recentOrders": [
                    present_order_list_item(sf_order) for sf_order in self.orders().order_by("-placed_at", "-id")[:5]
                ],
                "lowStock": low_stock_rows[:8],
            }
        )


# -- products -------------------------------------------------------------------------------------


class ProductsView(BackofficeView):
    def get(self, request):
        staff_auth.require_staff(request)
        params = request.query_params
        q = (query_one(params, "q") or "").strip().lower()
        category = query_one(params, "category")
        status = query_one(params, "status") or "all"
        stock = query_one(params, "stock")
        sort = query_one(params, "sort") or "updated-desc"

        queryset = self.products()
        if category:
            queryset = queryset.filter(category__slug=category)
        if q:
            queryset = queryset.filter(
                Q(product__name__icontains=q)
                | Q(subtitle__icontains=q)
                | Q(slug__icontains=q)
                | Q(variants__variant__sku__icontains=q)
            ).distinct()
        products = list(queryset)
        if status in ("active", "archived"):
            products = [p for p in products if p.is_active == (status == "active")]
        if stock:
            products = [p for p in products if product_stock_status(list(p.variants.all())) == stock]

        def total_stock(product):
            return sum(variant.available_quantity for variant in product.variants.all())

        sorters = {
            "name-asc": (lambda p: p.name.lower(), False),
            "price-asc": (lambda p: p.price_amount, False),
            "price-desc": (lambda p: p.price_amount, True),
            "stock-asc": (total_stock, False),
        }
        key, reverse = sorters.get(sort, (lambda p: (p.updated_at, p.id), True))
        products.sort(key=key, reverse=reverse)
        currency = self.store.currency
        return Response(paginate([present_product_list_item(p, currency) for p in products], params))

    def post(self, request):
        staff = staff_auth.require_admin(request)
        data = validated(ProductInputSerializer, request.data)
        listing = save_product(self.store, data)
        self.record(staff, "product.created", listing.product, productId=listing.public_id)
        return Response(present_product(self.product(listing.public_id), self.store.currency), status=201)


class ProductItemView(BackofficeView):
    def get(self, request, product_id: str):
        staff_auth.require_staff(request)
        return Response(present_product(self.product(product_id), self.store.currency))

    def patch(self, request, product_id: str):
        staff = staff_auth.require_admin(request)
        product = self.product(product_id)
        data = validated(ProductInputSerializer, request.data)
        with transaction.atomic():
            locked = StorefrontProduct.objects.select_for_update().get(pk=product.pk)
            check_stale(data.get("expectedUpdatedAt"), iso(locked.updated_at), present_product(product, self.store.currency))
            save_product(self.store, data, listing=locked)
            self.record(staff, "product.updated", product.product, productId=product.public_id)
        return Response(present_product(self.product(product_id), self.store.currency))


class ProductStatusView(BackofficeView):
    def patch(self, request, product_id: str):
        staff = staff_auth.require_admin(request)
        product = self.product(product_id)
        data = validated(ProductStatusSerializer, request.data)
        with transaction.atomic():
            locked = StorefrontProduct.objects.select_for_update().get(pk=product.pk)
            check_stale(data.get("expectedUpdatedAt"), iso(locked.updated_at), present_product(product, self.store.currency))
            locked.is_published = data["isActive"]
            locked.save(update_fields=["is_published", "updated_at"])
            self.record(
                staff, "product.published" if data["isActive"] else "product.archived", product.product,
                productId=product.public_id,
            )
        return Response(present_product(self.product(product_id), self.store.currency))


# -- categories -----------------------------------------------------------------------------------


def _slug_taken() -> StorefrontError:
    return StorefrontError(409, "SLUG_TAKEN", "This URL slug is already used.", {"slug": ["This URL slug is already used."]})


class CategoriesView(BackofficeView):
    def categories(self):
        return (
            Category.objects.filter(business_id=self.store.business_id)
            .annotate(product_count=Count("products"))
            .order_by("position", "id")
        )

    def get(self, request):
        staff_auth.require_staff(request)
        return Response({"items": [present_category(c, c.product_count) for c in self.categories()]})

    def post(self, request):
        staff = staff_auth.require_admin(request)
        data = validated(CategoryInputSerializer, request.data)
        business_id = self.store.business_id
        if Category.objects.filter(business_id=business_id, slug=data["slug"]).exists():
            raise _slug_taken()
        category = Category.objects.create(
            business_id=business_id,
            public_id=next_category_id(business_id, data["slug"]),
            slug=data["slug"],
            name=data["name"],
            description=data.get("description", ""),
            image=media_image(business_id, data.get("imageMediaId"), "imageMediaId"),
            position=Category.objects.filter(business_id=business_id).count(),
        )
        self.record(staff, "category.created", category, categoryId=category.public_id)
        return Response(present_category(category, 0), status=201)


class CategoryItemView(BackofficeView):
    def category(self, category_id: str) -> Category:
        category = Category.objects.filter(business_id=self.store.business_id, public_id=category_id).first()
        if category is None:
            raise not_found("Category")
        return category

    def patch(self, request, category_id: str):
        staff = staff_auth.require_admin(request)
        category = self.category(category_id)
        count = category.products.count()
        data = validated(CategoryInputSerializer, request.data)
        check_stale(data.get("expectedUpdatedAt"), iso(category.updated_at), present_category(category, count))
        business_id = self.store.business_id
        if Category.objects.filter(business_id=business_id, slug=data["slug"]).exclude(pk=category.pk).exists():
            raise _slug_taken()
        with transaction.atomic():
            category.slug = data["slug"]
            category.name = data["name"]
            category.description = data.get("description", "")
            category.image = media_image(business_id, data.get("imageMediaId"), "imageMediaId")
            category.save()
            # Canonical products carry the category name as text.
            core.Product.objects.filter(storefront__category=category).update(
                category=category.name[:150], updated_at=timezone.now()
            )
            self.record(staff, "category.updated", category, categoryId=category.public_id)
        return Response(present_category(category, count))

    def delete(self, request, category_id: str):
        staff = staff_auth.require_admin(request)
        category = self.category(category_id)
        count = category.products.count()
        if count:
            raise StorefrontError(
                409,
                "CATEGORY_NOT_EMPTY",
                f"Move or archive its {count} products first.",
                details={"productCount": count},
            )
        self.record(staff, "category.deleted", category, categoryId=category.public_id, slug=category.slug)
        category.delete()
        return Response(status=204)


class CategoryReorderView(CategoriesView):
    def post(self, request):
        staff = staff_auth.require_admin(request)
        ids = validated(CategoryReorderSerializer, request.data)["ids"]
        categories = {c.public_id: c for c in self.categories()}
        if len(ids) != len(categories) or set(ids) != set(categories):
            raise StorefrontError(400, "VALIDATION_FAILED", "All category ids must be provided.", {"ids": ["All category ids must be provided."]})
        with transaction.atomic():
            for position, category_id in enumerate(ids):
                Category.objects.filter(pk=categories[category_id].pk).update(position=position, updated_at=timezone.now())
            self.record(staff, "category.reordered", self.store, order=ids)
        return Response({"items": [present_category(c, c.product_count) for c in self.categories()]})


# -- inventory ------------------------------------------------------------------------------------


class InventoryView(BackofficeView):
    def get(self, request):
        staff_auth.require_staff(request)
        params = request.query_params
        q = (query_one(params, "q") or "").strip().lower()
        stock = query_one(params, "stock")
        rows = []
        for product in self.products():
            if not product.is_active:
                continue
            first_image = image_ref(next(iter(product.images.all()), None), self.store.business_id)
            for variant in product.variants.all():
                haystack = f"{product.name} {product.slug} {variant.sku} {variant.title}".lower()
                if q and q not in haystack:
                    continue
                if stock and stock != "all" and variant.stock_status != stock:
                    continue
                rows.append(present_inventory_row(variant, first_image))
        rows.sort(key=lambda row: (row["availableQuantity"], row["productName"].lower()))
        return Response(paginate(rows, params))


class InventoryAdjustView(BackofficeView):
    def post(self, request):
        staff = staff_auth.require_admin(request)
        changes = validated(InventoryAdjustSerializer, request.data)["changes"]
        variant_ids = [change["variantId"] for change in changes]
        variants = {
            v.public_id: v
            for v in StorefrontVariant.objects.filter(business_id=self.store.business_id, public_id__in=variant_ids)
        }
        for variant_id in variant_ids:
            if variant_id not in variants:
                raise StorefrontError(404, "VARIANT_NOT_FOUND", "Variant not found.", details={"variantId": variant_id})
        now = timezone.now()
        with transaction.atomic():
            canonical_ids = sorted(variants[change["variantId"]].variant_id for change in changes)
            locked = {
                row.pk: row
                for row in core.ProductVariant.objects.select_for_update().filter(pk__in=canonical_ids).order_by("id")
            }
            touched = set()
            for change in changes:
                sf_variant = variants[change["variantId"]]
                row = locked[sf_variant.variant_id]
                before = row.inventory_quantity
                core.ProductVariant.objects.filter(pk=row.pk).update(
                    inventory_quantity=change["availableQuantity"], updated_at=now
                )
                touched.add(sf_variant.product_id)
                self.record(
                    staff, "inventory.adjusted", row,
                    variantId=sf_variant.public_id, before=before, after=change["availableQuantity"],
                )
            for listing in StorefrontProduct.objects.filter(pk__in=touched).select_related("product"):
                sync_product_inventory(listing.product)
        fresh = {
            v.public_id: v
            for v in StorefrontVariant.objects.filter(business_id=self.store.business_id, public_id__in=variant_ids)
            .select_related("variant", "product__product")
        }
        return Response({"items": [present_inventory_row(fresh[variant_id], None) for variant_id in variant_ids]})


# -- media ----------------------------------------------------------------------------------------


class MediaView(BackofficeView):
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        staff_auth.require_staff(request)
        q = (query_one(request.query_params, "q") or "").strip()
        queryset = StorefrontMedia.objects.filter(business_id=self.store.business_id)
        if q:
            queryset = queryset.filter(Q(filename__icontains=q) | Q(alt__icontains=q))
        items = [present_media(media, media_usage(media)) for media in queryset]
        return Response(paginate(items, request.query_params))

    def post(self, request):
        staff = staff_auth.require_admin(request)
        upload = request.FILES.get("file")
        if upload is None:
            raise StorefrontError(400, "VALIDATION_FAILED", "Validation failed.", {"file": ["Choose an image to upload."]})
        alt = request.data.get("alt", "")
        media = store_upload(self.store.business_id, upload, alt if isinstance(alt, str) else "")
        self.record(staff, "media.uploaded", media, mediaId=media.public_id, sizeBytes=media.size_bytes)
        return Response(present_media(media, []), status=201)


class MediaItemView(BackofficeView):
    def media(self, media_id: str) -> StorefrontMedia:
        media = StorefrontMedia.objects.filter(business_id=self.store.business_id, public_id=media_id).first()
        if media is None:
            raise not_found("Media")
        return media

    def patch(self, request, media_id: str):
        staff = staff_auth.require_admin(request)
        media = self.media(media_id)
        alt = request.data.get("alt") if isinstance(request.data, dict) else None
        if isinstance(alt, str):
            media.alt = alt[:500]
            media.save(update_fields=["alt"])
            self.record(staff, "media.updated", media, mediaId=media.public_id)
        return Response(present_media(media, media_usage(media)))

    def delete(self, request, media_id: str):
        staff = staff_auth.require_admin(request)
        media = self.media(media_id)
        usage = media_usage(media)
        if usage:
            raise StorefrontError(409, "MEDIA_IN_USE", "This image is used by other items.", details={"usage": usage})
        self.record(staff, "media.deleted", media, mediaId=media.public_id, filename=media.filename)
        if media.file:
            media.file.delete(save=False)
        media.delete()
        return Response(status=204)


class MediaFileView(StorefrontAPIView):
    """Public bytes of an uploaded image (``/api/store/media/<id>`` through the storefront proxy)."""

    authentication_classes: list = []
    public_cacheable = True

    def get(self, request, media_id: str):
        media = StorefrontMedia.objects.filter(business_id=self.store.business_id, public_id=media_id).first()
        if media is None or not media.file or not media.file.storage.exists(media.file.name):
            raise not_found("Media")
        response = FileResponse(media.file.open("rb"), content_type=media.content_type)
        response["Cache-Control"] = "public, max-age=86400"
        response["X-Content-Type-Options"] = "nosniff"
        return response


# -- orders ---------------------------------------------------------------------------------------


class OrdersView(BackofficeView):
    def get(self, request):
        staff_auth.require_staff(request)
        params = request.query_params
        q = (query_one(params, "q") or "").strip().lower()
        status = query_one(params, "status")
        pay = query_one(params, "paymentStatus")
        from_date, to_date = query_one(params, "from"), query_one(params, "to")
        sort = query_one(params, "sort") or "placed-desc"
        zone = self.local_zone()

        orders = []
        for sf_order in self.orders():
            address = sf_order.shipping_address or {}
            haystack = " ".join(
                [sf_order.number, sf_order.email, str(address.get("firstName", "")), str(address.get("lastName", ""))]
            ).lower()
            day = timezone.localtime(sf_order.placed_at, zone).date().isoformat()
            if (
                (q and q not in haystack)
                or (status and order_status(sf_order.order) != status)
                or (pay and payment_status(sf_order.order) != pay)
                or (from_date and day < from_date)
                or (to_date and day > to_date)
            ):
                continue
            orders.append(sf_order)
        if sort == "placed-asc":
            orders.sort(key=lambda o: (o.placed_at, o.id))
        elif sort == "total-desc":
            orders.sort(key=lambda o: (o.order.total_amount, o.id), reverse=True)
        else:
            orders.sort(key=lambda o: (o.placed_at, o.id), reverse=True)
        return Response(paginate([present_order_list_item(o) for o in orders], params))


def _invalid_transition(field: str, current: str, target: str, allowed: list[str]) -> StorefrontError:
    return StorefrontError(
        409,
        "INVALID_TRANSITION",
        "This change isn't allowed from the current status.",
        details={"field": field, "from": current, "to": target, "allowed": allowed},
    )


class OrderItemView(BackofficeView):
    def get(self, request, number: str):
        staff_auth.require_staff(request)
        return Response(present_admin_order(self.order(number), self.store))

    def patch(self, request, number: str):
        staff = staff_auth.require_admin(request)
        sf_order = self.order(number)
        data = validated(OrderUpdateSerializer, request.data)
        now = timezone.now()
        with transaction.atomic():
            locked = StorefrontOrder.objects.select_for_update().select_related("order").get(pk=sf_order.pk)
            check_stale(data["expectedUpdatedAt"], iso(locked.updated_at), present_admin_order(sf_order, self.store))
            order = core.Order.objects.select_for_update().get(pk=locked.order_id)
            current_status, current_payment = order_status(sf_order.order), payment_status(sf_order.order)
            for field, transitions, current in (
                ("status", ORDER_STATUS_TRANSITIONS, current_status),
                ("paymentStatus", PAYMENT_STATUS_TRANSITIONS, current_payment),
            ):
                target = data.get(field)
                if target and target != current and target not in transitions.get(current, []):
                    raise _invalid_transition(field, current, target, transitions.get(current, []))

            events = []
            changed = False
            target = data.get("status")
            if target and target != current_status:
                moved = advance_order_status(
                    order, ORDER_STATUS_MAP[target], changed_at=now,
                    note=f"Storefront admin: {staff.display_name}", source="STOREFRONT_ADMIN",
                )
                if not moved:
                    raise _invalid_transition("status", current_status, target, ORDER_STATUS_TRANSITIONS.get(current_status, []))
                if target == "cancelled":
                    self.restock(order, now)
                events.append(("status", current_status, target, None))
                changed = True

            target_payment = data.get("paymentStatus")
            if target_payment and target_payment != current_payment:
                moved = apply_payment_status(
                    order, self.store.connection, PAYMENT_STATUS_MAP[target_payment], occurred_at=now,
                    reason=f"Storefront admin refund by {staff.display_name}", refund_ref=f"{locked.public_id}:refund",
                )
                if not moved:
                    raise _invalid_transition(
                        "paymentStatus", current_payment, target_payment, PAYMENT_STATUS_TRANSITIONS.get(current_payment, [])
                    )
                events.append(("payment", current_payment, target_payment, None))
                changed = True

            if "staffNote" in data and data["staffNote"] != locked.staff_note:
                locked.staff_note = data["staffNote"]
                events.append(("note", None, None, data["staffNote"]))

            for event_type, before, after, note in events:
                StorefrontOrderEvent.objects.create(
                    order=locked, occurred_at=now, event_type=event_type, from_status=before, to_status=after,
                    actor=staff.display_name, actor_user=staff.user, note=note,
                )
            locked.save()
            if events:
                self.record(
                    staff, "order.updated", order, number=locked.number,
                    changes=[{"type": t, "from": b, "to": a} for t, b, a, _ in events],
                )
            if changed:
                business_id = self.store.business_id
                transaction.on_commit(lambda: refresh_intelligence(business_id, now))
        return Response(present_admin_order(self.order(number), self.store))

    @staticmethod
    def restock(order: core.Order, now) -> None:
        """Cancelled before shipping: put the units back on the canonical variants."""
        products = set()
        for item in order.orderitem_set.filter(product_variant__isnull=False).select_related("product_variant__product"):
            core.ProductVariant.objects.filter(pk=item.product_variant_id).update(
                inventory_quantity=F("inventory_quantity") + item.quantity, updated_at=now
            )
            products.add(item.product_variant.product)
        for product in products:
            sync_product_inventory(product)


# -- customers ------------------------------------------------------------------------------------


class CustomersView(BackofficeView):
    def stats(self) -> dict[int, dict[str, Any]]:
        accounts = {a.pk: a for a in CustomerAccount.objects.filter(business_id=self.store.business_id)}
        by_email = {a.email.lower(): a.pk for a in accounts.values()}
        grouped: dict[int, list[StorefrontOrder]] = defaultdict(list)
        for sf_order in self.orders().order_by("-placed_at", "-id"):
            owner = sf_order.account_id if sf_order.account_id in accounts else by_email.get(sf_order.email.lower())
            if owner is not None:
                grouped[owner].append(sf_order)
        subscribed = set(
            NewsletterSubscriber.objects.filter(business_id=self.store.business_id).values_list("email", flat=True)
        )
        subscribed = {email.lower() for email in subscribed}
        result = {}
        for pk, account in accounts.items():
            orders = grouped.get(pk, [])
            result[pk] = {
                "account": account,
                "orderCount": len(orders),
                "totalSpent": sum(
                    to_minor(o.order.total_amount) for o in orders if order_status(o.order) != "cancelled"
                ),
                "lastOrderAt": iso(orders[0].placed_at) if orders else None,
                "recentOrders": [present_order_list_item(o) for o in orders[:20]],
                "newsletterSubscribed": account.email.lower() in subscribed,
            }
        return result

    def get(self, request):
        staff_auth.require_staff(request)
        params = request.query_params
        q = (query_one(params, "q") or "").strip().lower()
        sort = query_one(params, "sort") or "created-desc"
        rows = list(self.stats().values())
        if q:
            rows = [
                row for row in rows
                if q in f"{row['account'].email} {row['account'].first_name} {row['account'].last_name}".lower()
            ]
        if sort == "spent-desc":
            rows.sort(key=lambda row: row["totalSpent"], reverse=True)
        elif sort == "name-asc":
            rows.sort(key=lambda row: f"{row['account'].first_name} {row['account'].last_name}".lower())
        else:
            rows.sort(key=lambda row: (row["account"].created_at, row["account"].pk), reverse=True)
        currency = self.store.currency
        return Response(paginate([present_customer_list_item(row["account"], row, currency) for row in rows], params))


class CustomerItemView(CustomersView):
    def get(self, request, customer_id: str):
        staff_auth.require_staff(request)
        account = CustomerAccount.objects.filter(business_id=self.store.business_id, public_id=customer_id).first()
        if account is None:
            raise not_found("Customer")
        return Response(present_customer(account, self.stats()[account.pk], self.store.currency))


# -- home content, settings, newsletter -----------------------------------------------------------


class HomeContentView(BackofficeView):
    def home(self) -> HomeContent:
        home = HomeContent.objects.filter(business_id=self.store.business_id).first()
        if home is None:
            raise not_found("Home content")
        return home

    def get(self, request):
        staff_auth.require_staff(request)
        home = self.home()
        return Response(present_home(home.content, home.updated_at, self.store.business_id))

    def patch(self, request):
        staff = staff_auth.require_admin(request)
        home = self.home()
        business_id = self.store.business_id
        data = validated(HomeContentInputSerializer, request.data)
        check_stale(data["expectedUpdatedAt"], iso(home.updated_at), present_home(home.content, home.updated_at, business_id))
        slugs = data["featuredCategorySlugs"]
        if Category.objects.filter(business_id=business_id, slug__in=slugs).count() != len(set(slugs)):
            raise StorefrontError(
                400, "VALIDATION_FAILED", "Category does not exist.", {"featuredCategorySlugs": ["Category not found."]}
            )
        hero_image = media_image(business_id, data["hero"]["imageMediaId"], "hero.imageMediaId")
        editorial_image = media_image(business_id, data["editorial"]["imageMediaId"], "editorial.imageMediaId")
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
            "values": [dict(value) for value in data["values"]],
        }
        home.save()
        self.record(staff, "home_content.updated", home)
        return Response(present_home(home.content, home.updated_at, business_id))


class SettingsView(BackofficeView):
    def get(self, request):
        staff_auth.require_staff(request)
        return Response(present_settings(self.settings_store()))

    def respond(self, status: int = 200) -> Response:
        StorefrontSettings.objects.filter(pk=self.store.pk).update(updated_at=timezone.now())
        return Response(present_settings(self.settings_store()), status=status)


class SettingsStoreView(SettingsView):
    def patch(self, request):
        staff = staff_auth.require_admin(request)
        store = self.settings_store()
        data = validated(StoreSettingsInputSerializer, request.data)
        check_stale(data["expectedUpdatedAt"], iso(store.updated_at), present_settings(store))
        threshold = data["freeShippingThreshold"]
        if threshold and threshold["currency"] != store.currency:
            raise StorefrontError(
                400, "VALIDATION_FAILED", "Validation failed.", {"freeShippingThreshold": [f"Currency must be {store.currency}."]}
            )
        store.name = data["name"]
        store.tagline = data["tagline"]
        store.support_email = data["supportEmail"]
        store.tax_rate_bps = data["taxRateBps"]
        store.tax_label = data["taxLabel"]
        store.max_quantity_per_line = data["maxQuantityPerLine"]
        store.free_shipping_threshold_amount = threshold["amount"] if threshold else None
        store.save()
        self.record(staff, "settings.updated", store)
        return self.respond()


def _shipping_fields(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "label": data["label"],
        "description": data["description"],
        "price_amount": data["price"]["amount"],
        "free_over_threshold": data["freeOverThreshold"],
        "estimated_min_days": data["estimatedDays"]["min"],
        "estimated_max_days": data["estimatedDays"]["max"],
        "is_active": data["isActive"],
    }


def _last_shipping_method() -> StorefrontError:
    return StorefrontError(409, "LAST_SHIPPING_METHOD", "Keep at least one active delivery method.")


class ShippingMethodsView(SettingsView):
    def post(self, request):
        staff = staff_auth.require_admin(request)
        data = validated(CreateShippingMethodInputSerializer, request.data)
        methods = ShippingMethod.objects.filter(store=self.store)
        if methods.filter(external_id=data["id"]).exists():
            raise StorefrontError(409, "SLUG_TAKEN", "This ID is already used.", {"id": ["This ID is already used."]})
        method = ShippingMethod.objects.create(
            store=self.store, external_id=data["id"], position=methods.count(), **_shipping_fields(data)
        )
        self.record(staff, "shipping_method.created", method, methodId=method.external_id)
        return self.respond(201)


class ShippingMethodItemView(SettingsView):
    def method(self, method_id: str) -> ShippingMethod:
        method = ShippingMethod.objects.filter(store=self.store, external_id=method_id).first()
        if method is None:
            raise not_found("Shipping method")
        return method

    def patch(self, request, method_id: str):
        staff = staff_auth.require_admin(request)
        method = self.method(method_id)
        data = validated(ShippingMethodInputSerializer, request.data)
        active = ShippingMethod.objects.filter(store=self.store, is_active=True).count()
        if method.is_active and not data["isActive"] and active <= 1:
            raise _last_shipping_method()
        for field, value in _shipping_fields(data).items():
            setattr(method, field, value)
        method.save()
        self.record(staff, "shipping_method.updated", method, methodId=method.external_id)
        return self.respond()

    def delete(self, request, method_id: str):
        staff = staff_auth.require_admin(request)
        method = self.method(method_id)
        if method.is_active and ShippingMethod.objects.filter(store=self.store, is_active=True).count() <= 1:
            raise _last_shipping_method()
        self.record(staff, "shipping_method.deleted", method, methodId=method.external_id)
        method.delete()
        return self.respond()


class PaymentMethodItemView(SettingsView):
    def patch(self, request, method_id: str):
        staff = staff_auth.require_admin(request)
        method = PaymentMethod.objects.filter(store=self.store, external_id=method_id).first()
        if method is None:
            raise not_found("Payment method")
        enabled = validated(PaymentMethodInputSerializer, request.data)["enabled"]
        if method.enabled and not enabled and PaymentMethod.objects.filter(store=self.store, enabled=True).count() <= 1:
            raise StorefrontError(409, "LAST_PAYMENT_METHOD", "Keep at least one payment method enabled.")
        method.enabled = enabled
        method.save(update_fields=["enabled"])
        self.record(staff, "payment_method.updated", method, methodId=method.external_id, enabled=enabled)
        return self.respond()


class NewsletterView(BackofficeView):
    def get(self, request):
        staff_auth.require_staff(request)
        q = (query_one(request.query_params, "q") or "").strip()
        queryset = NewsletterSubscriber.objects.filter(business_id=self.store.business_id)
        if q:
            queryset = queryset.filter(email__icontains=q)
        items = [present_newsletter_subscriber(s) for s in queryset.order_by("-created_at", "-id")]
        return Response(paginate(items, request.query_params))
