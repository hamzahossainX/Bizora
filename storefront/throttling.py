"""Per-business, per-client rate limits for the public storefront API."""

from __future__ import annotations

from django.conf import settings
from rest_framework.throttling import SimpleRateThrottle

DEFAULT_RATES = {
    "storefront_read": "600/min",
    "storefront_write": "120/min",
    "storefront_auth": "30/min",
    "storefront_events": "240/min",
}


class _StorefrontThrottle(SimpleRateThrottle):
    scope = "storefront_read"

    def get_rate(self):
        configured = getattr(settings, "STOREFRONT", {}).get("THROTTLE_RATES", {})
        return configured.get(self.scope, DEFAULT_RATES[self.scope])

    def get_cache_key(self, request, view):
        business = getattr(view, "business_slug", "") or ""
        return self.cache_format % {"scope": self.scope, "ident": f"{business}:{self.get_ident(request)}"}


class ReadThrottle(_StorefrontThrottle):
    scope = "storefront_read"


class WriteThrottle(_StorefrontThrottle):
    scope = "storefront_write"


class AuthThrottle(_StorefrontThrottle):
    scope = "storefront_auth"


class EventsThrottle(_StorefrontThrottle):
    scope = "storefront_events"
