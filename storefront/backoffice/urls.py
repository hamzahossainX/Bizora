"""Back office routes, mounted at ``/storefront/<business>/v1/admin/``."""

from django.urls import path

from storefront.backoffice import views

urlpatterns = [
    path("auth/sign-in", views.SignInView.as_view(), name="storefront-admin-sign-in"),
    path("auth/sign-out", views.SignOutView.as_view(), name="storefront-admin-sign-out"),
    path("auth/me", views.MeView.as_view(), name="storefront-admin-me"),
    path("meta", views.MetaView.as_view(), name="storefront-admin-meta"),
    path("dashboard", views.DashboardView.as_view(), name="storefront-admin-dashboard"),
    path("products", views.ProductsView.as_view(), name="storefront-admin-products"),
    path("products/<str:product_id>/status", views.ProductStatusView.as_view(), name="storefront-admin-product-status"),
    path("products/<str:product_id>", views.ProductItemView.as_view(), name="storefront-admin-product"),
    path("categories", views.CategoriesView.as_view(), name="storefront-admin-categories"),
    path("categories/reorder", views.CategoryReorderView.as_view(), name="storefront-admin-category-reorder"),
    path("categories/<str:category_id>", views.CategoryItemView.as_view(), name="storefront-admin-category"),
    path("inventory", views.InventoryView.as_view(), name="storefront-admin-inventory"),
    path("inventory/adjust", views.InventoryAdjustView.as_view(), name="storefront-admin-inventory-adjust"),
    path("media", views.MediaView.as_view(), name="storefront-admin-media"),
    path("media/<str:media_id>", views.MediaItemView.as_view(), name="storefront-admin-media-item"),
    path("orders", views.OrdersView.as_view(), name="storefront-admin-orders"),
    path("orders/<str:number>", views.OrderItemView.as_view(), name="storefront-admin-order"),
    path("customers", views.CustomersView.as_view(), name="storefront-admin-customers"),
    path("customers/<str:customer_id>", views.CustomerItemView.as_view(), name="storefront-admin-customer"),
    path("content/home", views.HomeContentView.as_view(), name="storefront-admin-home"),
    path("settings", views.SettingsView.as_view(), name="storefront-admin-settings"),
    path("settings/store", views.SettingsStoreView.as_view(), name="storefront-admin-settings-store"),
    path("settings/shipping-methods", views.ShippingMethodsView.as_view(), name="storefront-admin-shipping-methods"),
    path(
        "settings/shipping-methods/<str:method_id>",
        views.ShippingMethodItemView.as_view(),
        name="storefront-admin-shipping-method",
    ),
    path(
        "settings/payment-methods/<str:method_id>",
        views.PaymentMethodItemView.as_view(),
        name="storefront-admin-payment-method",
    ),
    path("newsletter", views.NewsletterView.as_view(), name="storefront-admin-newsletter"),
]
