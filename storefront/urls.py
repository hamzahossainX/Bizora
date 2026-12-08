"""Storefront ``/v1`` routes, mounted at ``/storefront/<business_slug>/v1/``."""

from django.urls import include, path, re_path

from storefront.views.accounts import MeView, RegisterView, SignInView, SignOutView
from storefront.views.base import UnknownRouteView
from storefront.views.cart import CartItemsView, CartLineView, CartView
from storefront.backoffice.views import MediaFileView
from storefront.views.events import EventsView
from storefront.views.checkout import CheckoutQuoteView, CheckoutView, OrderDetailView, OrdersView
from storefront.views.catalog import (
    CategoriesView,
    ProductDetailView,
    ProductsView,
    RelatedProductsView,
    SuggestView,
)
from storefront.views.content import HomeView, NewsletterView, StoreView

urlpatterns = [
    path("store", StoreView.as_view(), name="storefront-store"),
    path("content/home", HomeView.as_view(), name="storefront-home"),
    path("newsletter", NewsletterView.as_view(), name="storefront-newsletter"),
    path("categories", CategoriesView.as_view(), name="storefront-categories"),
    path("products", ProductsView.as_view(), name="storefront-products"),
    path("products/<slug:slug>/related", RelatedProductsView.as_view(), name="storefront-related"),
    path("products/<slug:slug>", ProductDetailView.as_view(), name="storefront-product"),
    path("search/suggest", SuggestView.as_view(), name="storefront-suggest"),
    path("cart", CartView.as_view(), name="storefront-cart"),
    path("cart/items", CartItemsView.as_view(), name="storefront-cart-items"),
    path("cart/items/<str:line_id>", CartLineView.as_view(), name="storefront-cart-line"),
    path("auth/register", RegisterView.as_view(), name="storefront-register"),
    path("auth/sign-in", SignInView.as_view(), name="storefront-sign-in"),
    path("auth/sign-out", SignOutView.as_view(), name="storefront-sign-out"),
    path("auth/me", MeView.as_view(), name="storefront-me"),
    path("checkout/quote", CheckoutQuoteView.as_view(), name="storefront-checkout-quote"),
    path("checkout", CheckoutView.as_view(), name="storefront-checkout"),
    path("orders", OrdersView.as_view(), name="storefront-orders"),
    path("orders/<str:number>", OrderDetailView.as_view(), name="storefront-order"),
    path("events", EventsView.as_view(), name="storefront-events"),
    path("media/<str:media_id>", MediaFileView.as_view(), name="storefront-media-file"),
    path("admin/", include("storefront.backoffice.urls")),
    # The contract checker expects a JSON error envelope, not Django's HTML 404.
    re_path(r"^.*$", UnknownRouteView.as_view(), name="storefront-unknown"),
]
