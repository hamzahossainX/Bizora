"""Read-only back office API views."""

from __future__ import annotations

from datetime import datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework.request import Request
from rest_framework.response import Response

from backoffice.auth import require_staff
from backoffice.presenters import (
    image_ref,
    paginated,
    present_admin_order,
    present_category,
    present_customer,
    present_customer_list_item,
    present_home,
    present_inventory_row,
    present_media,
    present_newsletter_subscriber,
    present_order_list_item,
    present_product,
    present_product_list_item,
    present_settings,
)
from backoffice.query import paginate, query_one
from backoffice.services.media_library import compute_media_usage
from backoffice.views import BackofficeAPIView
from storefront.errors import StorefrontError
from storefront.models import (
    Category,
    Customer,
    HomeContent,
    NewsletterSubscriber,
    Order,
    Product,
    StoreConfig,
    Variant,
)
from storefront.presenters import money, product_stock_status

DHAKA = ZoneInfo("Asia/Dhaka")


def get_store() -> StoreConfig:
    store = StoreConfig.objects.first()
    if store is None:
        raise StorefrontError(404, "NOT_FOUND", "Store configuration not found.")
    return store


def local_date(value: datetime) -> str:
    return timezone.localtime(value, DHAKA).date().isoformat()


def customer_stats(customer: Customer, currency: str) -> dict[str, Any]:
    orders = list(
        Order.objects.filter(Q(customer=customer) | Q(email__iexact=customer.email))
        .select_related("customer")
        .prefetch_related("lines")
        .order_by("-placed_at", "-id")
    )
    total_spent = sum(order.total_amount for order in orders if order.status != "cancelled")
    return {
        "orderCount": len(orders),
        "totalSpent": total_spent,
        "lastOrderAt": timezone.localtime(orders[0].placed_at, DHAKA).isoformat()
        if orders
        else None,
        "recentOrders": [present_order_list_item(order, currency) for order in orders[:20]],
        "newsletterSubscribed": NewsletterSubscriber.objects.filter(
            email__iexact=customer.email
        ).exists(),
    }


class DashboardView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        require_staff(request)
        store = get_store()
        currency = store.currency
        range_param = query_one(request.query_params, "range") or "30d"
        if range_param not in ("7d", "30d", "90d"):
            raise StorefrontError(400, "VALIDATION_FAILED", "Invalid range parameter.")
        num_days = {"7d": 7, "30d": 30, "90d": 90}[range_param]

        today = timezone.now().astimezone(DHAKA).date()
        dates = [today - timedelta(days=offset) for offset in range(num_days - 1, -1, -1)]
        date_strings = [value.isoformat() for value in dates]
        from_date, to_date = date_strings[0], date_strings[-1]
        start = datetime.combine(dates[0], time.min, tzinfo=DHAKA)
        end = datetime.combine(today + timedelta(days=1), time.min, tzinfo=DHAKA)

        series_by_date = {
            value: {
                "date": value,
                "revenue": {"amount": 0, "currency": currency},
                "orders": 0,
            }
            for value in date_strings
        }
        orders = list(
            Order.objects.filter(placed_at__gte=start, placed_at__lt=end)
            .select_related("customer")
            .prefetch_related("lines")
            .order_by("placed_at", "id")
        )
        products_by_slug = {
            product.slug: product for product in Product.objects.select_related("category").prefetch_related("images")
        }
        sales: dict[str, dict[str, Any]] = {}
        total_revenue = 0
        order_count = 0

        for order in orders:
            if order.status == "cancelled":
                continue
            total_revenue += order.total_amount
            order_count += 1
            point = series_by_date.get(local_date(order.placed_at))
            if point is not None:
                point["revenue"]["amount"] += order.total_amount
                point["orders"] += 1
            for line in order.lines.all():
                product = products_by_slug.get(line.product_slug)
                product_id = product.public_id if product else line.product_slug
                entry = sales.setdefault(
                    product_id,
                    {
                        "productId": product_id,
                        "slug": line.product_slug,
                        "name": product.name if product else line.product_name,
                        "unitsSold": 0,
                        "revenueAmount": 0,
                    },
                )
                entry["unitsSold"] += line.quantity
                entry["revenueAmount"] += line.line_total_amount

        top_products = []
        for entry in sorted(sales.values(), key=lambda item: item["revenueAmount"], reverse=True)[:5]:
            product = products_by_slug.get(entry["slug"])
            first_image = product.images.first() if product else None
            top_products.append(
                {
                    "productId": entry["productId"],
                    "slug": entry["slug"],
                    "name": entry["name"],
                    "image": image_ref(first_image),
                    "unitsSold": entry["unitsSold"],
                    "revenue": money(entry["revenueAmount"], currency),
                }
            )

        new_customers = Customer.objects.filter(created_at__gte=start, created_at__lt=end).count()

        low_stock_rows = []
        low_stock_count = 0
        out_of_stock_count = 0
        for product in Product.objects.filter(is_active=True).prefetch_related("variants", "images"):
            for variant in product.variants.all():
                if variant.stock_status == "low_stock":
                    low_stock_count += 1
                elif variant.stock_status == "out_of_stock":
                    out_of_stock_count += 1
                if variant.available_quantity <= 5:
                    low_stock_rows.append(
                        present_inventory_row(variant, product, image_ref(product.images.first()))
                    )
        low_stock_rows.sort(key=lambda item: item["availableQuantity"])
        recent_orders = [
            present_order_list_item(order, currency)
            for order in Order.objects.select_related("customer")
            .prefetch_related("lines")
            .order_by("-placed_at", "-id")[:5]
        ]

        return Response(
            {
                "range": range_param,
                "from": from_date,
                "to": to_date,
                "revenue": money(total_revenue, currency),
                "orderCount": order_count,
                "averageOrderValue": money(
                    round(total_revenue / order_count) if order_count else 0, currency
                ),
                "newCustomers": new_customers,
                "lowStockCount": low_stock_count,
                "outOfStockCount": out_of_stock_count,
                "series": [series_by_date[value] for value in date_strings],
                "topProducts": top_products,
                "recentOrders": recent_orders,
                "lowStock": low_stock_rows[:8],
            }
        )


class ProductListView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        require_staff(request)
        store = get_store()
        currency = store.currency
        q = (query_one(request.query_params, "q") or "").strip().lower()
        category_slug = query_one(request.query_params, "category")
        status = query_one(request.query_params, "status") or "all"
        stock = query_one(request.query_params, "stock")
        sort = query_one(request.query_params, "sort") or "updated-desc"

        queryset = Product.objects.select_related("category").prefetch_related("variants", "images")
        if status == "active":
            queryset = queryset.filter(is_active=True)
        elif status == "archived":
            queryset = queryset.filter(is_active=False)
        if category_slug:
            queryset = queryset.filter(category__slug=category_slug)
        if q:
            queryset = queryset.filter(
                Q(name__icontains=q)
                | Q(subtitle__icontains=q)
                | Q(slug__icontains=q)
                | Q(variants__sku__icontains=q)
            ).distinct()

        products = list(queryset)
        if stock:
            products = [p for p in products if product_stock_status(p, p.variants.all()) == stock]

        if sort == "name-asc":
            products.sort(key=lambda p: p.name.lower())
        elif sort == "price-asc":
            products.sort(key=lambda p: p.price_amount)
        elif sort == "price-desc":
            products.sort(key=lambda p: p.price_amount, reverse=True)
        elif sort == "stock-asc":
            products.sort(key=lambda p: sum(v.available_quantity for v in p.variants.all()))
        else:
            products.sort(key=lambda p: (p.updated_at, p.id), reverse=True)

        items = [present_product_list_item(product, currency) for product in products]
        return Response(paginate(items, request.query_params))


class ProductDetailView(BackofficeAPIView):
    def get(self, request: Request, product_id: str) -> Response:
        require_staff(request)
        product = (
            Product.objects.select_related("category")
            .prefetch_related("variants", "images")
            .filter(public_id=product_id)
            .first()
        )
        if product is None:
            raise StorefrontError(404, "NOT_FOUND", "Product not found.")
        return Response(present_product(product, get_store().currency))


class CategoryListView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        require_staff(request)
        categories = Category.objects.annotate(
            annotated_product_count=Count("products")
        ).order_by("position", "id")
        items = [
            present_category(category, product_count=category.annotated_product_count)
            for category in categories
        ]
        return Response({"items": items})


class InventoryListView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        require_staff(request)
        currency = get_store().currency
        q = (query_one(request.query_params, "q") or "").strip().lower()
        stock = query_one(request.query_params, "stock")

        queryset = Variant.objects.filter(product__is_active=True).select_related("product").prefetch_related("product__images")
        if q:
            queryset = queryset.filter(
                Q(product__name__icontains=q)
                | Q(product__slug__icontains=q)
                | Q(sku__icontains=q)
                | Q(title__icontains=q)
            )
        variants = list(queryset)
        if stock and stock != "all":
            variants = [variant for variant in variants if variant.stock_status == stock]

        rows = [
            present_inventory_row(
                variant, variant.product, image_ref(variant.product.images.first())
            )
            for variant in variants
        ]
        rows.sort(key=lambda item: (item["availableQuantity"], item["productName"].lower()))
        return Response(paginate(rows, request.query_params))


class MediaListView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        require_staff(request)
        q = (query_one(request.query_params, "q") or "").strip().lower()
        from backoffice.models import Media

        queryset = Media.objects.all()
        if q:
            queryset = queryset.filter(Q(filename__icontains=q) | Q(alt__icontains=q))
        items = [present_media(media, compute_media_usage(media)) for media in queryset]
        return Response(paginate(items, request.query_params))


def _filtered_orders(params: Any) -> list[Order]:
    queryset = Order.objects.select_related("customer").prefetch_related("lines")
    q = (query_one(params, "q") or "").strip().lower()
    status = query_one(params, "status")
    payment_status = query_one(params, "paymentStatus")
    from_date = query_one(params, "from")
    to_date = query_one(params, "to")

    if status:
        queryset = queryset.filter(status=status)
    if payment_status:
        queryset = queryset.filter(payment_status=payment_status)
    if q:
        queryset = queryset.filter(
            Q(number__icontains=q)
            | Q(email__icontains=q)
            | Q(shipping_address__firstName__icontains=q)
            | Q(shipping_address__lastName__icontains=q)
        )
    orders = list(queryset)
    if from_date or to_date:
        orders = [
            order
            for order in orders
            if (not from_date or local_date(order.placed_at) >= from_date)
            and (not to_date or local_date(order.placed_at) <= to_date)
        ]
    return orders


class OrderListView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        require_staff(request)
        currency = get_store().currency
        orders = _filtered_orders(request.query_params)
        sort = query_one(request.query_params, "sort") or "placed-desc"
        if sort == "placed-asc":
            orders.sort(key=lambda order: (order.placed_at, order.id))
        elif sort == "total-desc":
            orders.sort(key=lambda order: (order.total_amount, order.id), reverse=True)
        else:
            orders.sort(key=lambda order: (order.placed_at, order.id), reverse=True)
        items = [present_order_list_item(order, currency) for order in orders]
        return Response(paginate(items, request.query_params))


class OrderDetailView(BackofficeAPIView):
    def get(self, request: Request, number: str) -> Response:
        require_staff(request)
        order = (
            Order.objects.select_related("customer")
            .prefetch_related("lines", "events")
            .filter(number=number)
            .first()
        )
        if order is None:
            raise StorefrontError(404, "NOT_FOUND", "Order not found.")
        return Response(present_admin_order(order, get_store().currency))


class CustomerListView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        require_staff(request)
        currency = get_store().currency
        q = (query_one(request.query_params, "q") or "").strip().lower()
        sort = query_one(request.query_params, "sort") or "created-desc"

        customers = list(Customer.objects.all())
        enriched = [(customer, customer_stats(customer, currency)) for customer in customers]
        if q:
            enriched = [
                (customer, stats)
                for customer, stats in enriched
                if q in customer.email.lower()
                or q in customer.first_name.lower()
                or q in customer.last_name.lower()
                or q in f"{customer.first_name} {customer.last_name}".lower()
            ]
        if sort == "spent-desc":
            enriched.sort(key=lambda pair: pair[1]["totalSpent"], reverse=True)
        elif sort == "name-asc":
            enriched.sort(
                key=lambda pair: f"{pair[0].first_name} {pair[0].last_name}".lower()
            )
        else:
            enriched.sort(key=lambda pair: (pair[0].created_at, pair[0].id), reverse=True)
        items = [
            present_customer_list_item(customer, stats, currency) for customer, stats in enriched
        ]
        return Response(paginate(items, request.query_params))


class CustomerDetailView(BackofficeAPIView):
    def get(self, request: Request, customer_id: str) -> Response:
        require_staff(request)
        customer = Customer.objects.filter(public_id=customer_id).first()
        if customer is None:
            raise StorefrontError(404, "NOT_FOUND", "Customer not found.")
        currency = get_store().currency
        return Response(present_customer(customer, customer_stats(customer, currency), currency))


class HomeContentView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        require_staff(request)
        home = HomeContent.objects.first()
        if home is None:
            raise StorefrontError(404, "NOT_FOUND", "Home content not found.")
        return Response(present_home(home.content, home.updated_at))


class SettingsView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        require_staff(request)
        store = StoreConfig.objects.prefetch_related(
            "shipping_methods", "payment_methods", "countries"
        ).first()
        if store is None:
            raise StorefrontError(404, "NOT_FOUND", "Store configuration not found.")
        return Response(present_settings(store, store.updated_at))


class NewsletterListView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        require_staff(request)
        q = (query_one(request.query_params, "q") or "").strip().lower()
        queryset = NewsletterSubscriber.objects.all()
        if q:
            queryset = queryset.filter(email__icontains=q)
        subscribers = list(queryset.order_by("-created_at", "-id"))
        items = [present_newsletter_subscriber(subscriber) for subscriber in subscribers]
        return Response(paginate(items, request.query_params))
