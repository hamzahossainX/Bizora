"""Storefront ``/v1`` routes, mounted at ``/storefront/<business_slug>/v1/``."""

from django.urls import path, re_path

from storefront.views.base import UnknownRouteView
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
    # The contract checker expects a JSON error envelope, not Django's HTML 404.
    re_path(r"^.*$", UnknownRouteView.as_view(), name="storefront-unknown"),
]
