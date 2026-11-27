"""Storefront API routes, mounted at /v1/."""

from django.urls import path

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

urlpatterns = [
    path("store", StoreView.as_view(), name="store"),
    path("content/home", HomeView.as_view(), name="home"),
    path("newsletter", NewsletterView.as_view(), name="newsletter"),
    path("categories", CategoriesView.as_view(), name="categories"),
    path("products", ProductsView.as_view(), name="products"),
    path("products/<slug:slug>/related", RelatedProductsView.as_view(), name="related-products"),
    path("products/<slug:slug>", ProductDetailView.as_view(), name="product-detail"),
    path("search/suggest", SuggestView.as_view(), name="suggest"),
]
