"""Storefront API routes, mounted at /v1/."""

from django.urls import path

from storefront.auth_views import (
    MeView,
    RegisterView,
    SignInView,
    SignOutView,
)
from storefront.cart_views import (
    CartItemsView,
    CartLineView,
    CartView,
)
from storefront.catalog_views import (
    CategoriesView,
    HomeView,
    NewsletterView,
    ProductDetailView,
    ProductsView,
    RelatedProductsView,
    StoreView,
    SuggestView,
)
from storefront.checkout_views import (
    CheckoutQuoteView,
    CheckoutView,
    OrderDetailView,
    OrdersView,
)

urlpatterns = [
    path("store", StoreView.as_view(), name="store"),
    path("content/home", HomeView.as_view(), name="home"),
    path("newsletter", NewsletterView.as_view(), name="newsletter"),
    path("categories", CategoriesView.as_view(), name="categories"),
    path("products", ProductsView.as_view(), name="products"),
    path("products/<slug:slug>/related", RelatedProductsView.as_view(), name="related-products"),
    path("products/<slug:slug>", ProductDetailView.as_view(), name="product-detail"),
    path("search/suggest", SuggestView.as_view(), name="suggest"),
    path("cart", CartView.as_view(), name="cart"),
    path("cart/items", CartItemsView.as_view(), name="cart-items"),
    path("cart/items/<str:line_id>", CartLineView.as_view(), name="cart-line"),
    path("auth/register", RegisterView.as_view(), name="register"),
    path("auth/sign-in", SignInView.as_view(), name="sign-in"),
    path("auth/sign-out", SignOutView.as_view(), name="sign-out"),
    path("auth/me", MeView.as_view(), name="me"),
    path("checkout/quote", CheckoutQuoteView.as_view(), name="checkout-quote"),
    path("checkout", CheckoutView.as_view(), name="checkout"),
    path("orders", OrdersView.as_view(), name="orders"),
    path("orders/<str:number>", OrderDetailView.as_view(), name="order-detail"),
]
