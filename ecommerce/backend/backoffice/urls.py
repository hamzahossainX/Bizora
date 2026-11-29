"""URL configuration for the back office API, mounted at /v1/admin/."""

from django.urls import path

from backoffice.read_views import (
    CategoryListView,
    CustomerDetailView,
    CustomerListView,
    DashboardView,
    HomeContentView,
    InventoryListView,
    MediaListView,
    NewsletterListView,
    OrderDetailView,
    OrderListView,
    ProductDetailView,
    ProductListView,
    SettingsView,
)
from backoffice.views import MetaView, MeView, SignInView, SignOutView

urlpatterns = [
    path("auth/sign-in", SignInView.as_view(), name="admin-sign-in"),
    path("auth/sign-out", SignOutView.as_view(), name="admin-sign-out"),
    path("auth/me", MeView.as_view(), name="admin-me"),
    path("meta", MetaView.as_view(), name="admin-meta"),
    path("dashboard", DashboardView.as_view(), name="admin-dashboard"),
    path("products", ProductListView.as_view(), name="admin-products"),
    path("products/<str:product_id>", ProductDetailView.as_view(), name="admin-product-detail"),
    path("categories", CategoryListView.as_view(), name="admin-categories"),
    path("inventory", InventoryListView.as_view(), name="admin-inventory"),
    path("media", MediaListView.as_view(), name="admin-media"),
    path("orders", OrderListView.as_view(), name="admin-orders"),
    path("orders/<str:number>", OrderDetailView.as_view(), name="admin-order-detail"),
    path("customers", CustomerListView.as_view(), name="admin-customers"),
    path("customers/<str:customer_id>", CustomerDetailView.as_view(), name="admin-customer-detail"),
    path("content/home", HomeContentView.as_view(), name="admin-home-content"),
    path("settings", SettingsView.as_view(), name="admin-settings"),
    path("newsletter", NewsletterListView.as_view(), name="admin-newsletter"),
]
