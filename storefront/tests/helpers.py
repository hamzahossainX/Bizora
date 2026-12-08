"""Shared fixtures for storefront channel tests."""

from __future__ import annotations

from django.core.cache import cache
from rest_framework.test import APIClient

from app import models as core
from storefront.services.provisioning import enable_storefront


def make_business(slug: str = "karughor", **extra) -> core.Business:
    return core.Business.objects.create(name=extra.pop("name", slug.title()), slug=slug, currency="BDT", **extra)


def make_store(slug: str = "karughor"):
    business = make_business(slug)
    return enable_storefront(business)


def base_url(slug: str = "karughor") -> str:
    return f"/storefront/{slug}/v1"


class StorefrontClient(APIClient):
    """APIClient that prefixes the tenant base path and sends JSON by default."""

    def __init__(self, slug: str = "karughor", **kwargs):
        super().__init__(**kwargs)
        self.prefix = base_url(slug)

    def sf_get(self, path: str, **kwargs):
        return self.get(self.prefix + path, **kwargs)

    def sf_post(self, path: str, data=None, **kwargs):
        return self.post(self.prefix + path, data, format="json", **kwargs)

    def sf_patch(self, path: str, data=None, **kwargs):
        return self.patch(self.prefix + path, data, format="json", **kwargs)

    def sf_delete(self, path: str, **kwargs):
        return self.delete(self.prefix + path, **kwargs)


def reset_throttles() -> None:
    cache.clear()
