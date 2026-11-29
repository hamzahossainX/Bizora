"""URL configuration for the back office API, mounted at /v1/admin/."""

from django.urls import path

from backoffice.read_views import (
    CustomerDetailView,
    CustomerListView,
    DashboardView,
    InventoryListView,
    NewsletterListView,
    OrderListView,
    SettingsView,
)
from backoffice.media_views import MediaItemView, MediaWriteView
from backoffice.views import MetaView, MeView, SignInView, SignOutView
from backoffice.write_views import (
    CategoryItemView,
    CategoryReorderView,
    CategoryWriteView,
    HomeContentWriteView,
    InventoryAdjustView,
    OrderItemView,
    PaymentMethodItemView,
    ProductItemView,
    ProductStatusView,
    ProductsWriteView,
    SettingsStoreView,
    ShippingMethodItemView,
    ShippingMethodsView,
)

urlpatterns = [
    path("auth/sign-in", SignInView.as_view(), name="admin-sign-in"),
    path("auth/sign-out", SignOutView.as_view(), name="admin-sign-out"),
    path("auth/me", MeView.as_view(), name="admin-me"),
    path("meta", MetaView.as_view(), name="admin-meta"),
    path("dashboard", DashboardView.as_view(), name="admin-dashboard"),
    path("products", ProductsWriteView.as_view(), name="admin-products"),
    path(
        "products/<str:product_id>/status",
        ProductStatusView.as_view(),
        name="admin-product-status",
    ),
    path("products/<str:product_id>", ProductItemView.as_view(), name="admin-product-detail"),
    path("categories", CategoryWriteView.as_view(), name="admin-categories"),
    path("categories/reorder", CategoryReorderView.as_view(), name="admin-category-reorder"),
    path("categories/<str:category_id>", CategoryItemView.as_view(), name="admin-category-detail"),
    path("inventory", InventoryListView.as_view(), name="admin-inventory"),
    path("inventory/adjust", InventoryAdjustView.as_view(), name="admin-inventory-adjust"),
    path("media", MediaWriteView.as_view(), name="admin-media"),
    path("media/<str:media_id>", MediaItemView.as_view(), name="admin-media-detail"),
    path("orders", OrderListView.as_view(), name="admin-orders"),
    path("orders/<str:number>", OrderItemView.as_view(), name="admin-order-detail"),
    path("customers", CustomerListView.as_view(), name="admin-customers"),
    path("customers/<str:customer_id>", CustomerDetailView.as_view(), name="admin-customer-detail"),
    path("content/home", HomeContentWriteView.as_view(), name="admin-home-content"),
    path("settings", SettingsView.as_view(), name="admin-settings"),
    path("settings/store", SettingsStoreView.as_view(), name="admin-settings-store"),
    path(
        "settings/shipping-methods",
        ShippingMethodsView.as_view(),
        name="admin-shipping-methods",
    ),
    path(
        "settings/shipping-methods/<str:method_id>",
        ShippingMethodItemView.as_view(),
        name="admin-shipping-method-detail",
    ),
    path(
        "settings/payment-methods/<str:method_id>",
        PaymentMethodItemView.as_view(),
        name="admin-payment-method-detail",
    ),
    path("newsletter", NewsletterListView.as_view(), name="admin-newsletter"),
]
