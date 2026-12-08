"""First-party behaviour tracking: storefront visits become Bizora website visitors, sessions and events.

* Browsing events (page, product and category views, search, checkout start) come from the
  storefront tracker through ``POST /events``.
* Cart changes, sign-in/sign-up and purchases are recorded server-side, so they cannot be forged
  or lost to ad blockers.
* Nothing is recorded unless the browser already holds the visitor cookie, which the tracker
  only obtains after the shopper allowed tracking.
* Visitors are linked to a canonical customer only from server-observed evidence (an
  authenticated session or an order placed by that browser), never from client-sent identifiers,
  and never if the visitor already belongs to a different customer.
"""

from __future__ import annotations

import re
import secrets
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any
from urllib.parse import parse_qs, urlsplit

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from app import models as core
from storefront.errors import StorefrontError
from storefront.models import StorefrontProduct, StorefrontSettings

VISITOR_COOKIE = "aur_vid"
SESSION_TIMEOUT = timedelta(minutes=30)
MAX_EVENTS_PER_BATCH = 50
MAX_URL_LENGTH = 2000
CLOCK_SKEW = timedelta(minutes=10)
VISITOR_KEY_RE = re.compile(r"^v_[a-f0-9]{24}$")

# Event types the browser may send, mapped to Bizora's canonical website event vocabulary.
CLIENT_EVENT_TYPES = {
    "page_view": "PAGE_VIEW",
    "product_view": "PRODUCT_VIEW",
    "category_view": "CATEGORY_VIEW",
    "search": "SEARCH",
    "begin_checkout": "BEGIN_CHECKOUT",
}


# -- cookies -------------------------------------------------------------------------------------


def visitor_key_from_request(request: Any) -> str | None:
    key = request.COOKIES.get(VISITOR_COOKIE)
    return key if key and VISITOR_KEY_RE.fullmatch(key) else None


def new_visitor_key() -> str:
    return f"v_{secrets.token_hex(12)}"


def set_visitor_cookie(response: Any, key: str) -> None:
    response.set_cookie(
        VISITOR_COOKIE,
        key,
        max_age=60 * 60 * 24 * 365,
        path="/",
        httponly=True,
        secure=settings.STOREFRONT["SECURE_COOKIES"],
        samesite="Lax",
    )


# -- request context -----------------------------------------------------------------------------


def _device_type(user_agent: str) -> str:
    agent = user_agent.lower()
    if "ipad" in agent or "tablet" in agent:
        return "TABLET"
    if "mobi" in agent or "android" in agent or "iphone" in agent:
        return "MOBILE"
    return "DESKTOP"


def _browser(user_agent: str) -> str | None:
    for marker, name in (("edg/", "Edge"), ("chrome/", "Chrome"), ("firefox/", "Firefox"), ("safari/", "Safari")):
        if marker in user_agent.lower():
            return name
    return None


def _clean_url(value: Any) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    return value.strip()[:MAX_URL_LENGTH]


def _traffic(landing_url: str | None, referrer: str | None, own_host: str | None) -> dict[str, Any]:
    params = parse_qs(urlsplit(landing_url).query) if landing_url else {}

    def first(name: str) -> str | None:
        values = params.get(name)
        return values[0][:150] if values and values[0] else None

    utm = {key: first(f"utm_{key}") for key in ("source", "medium", "campaign", "term", "content")}
    referrer_host = urlsplit(referrer).hostname if referrer else None
    if utm["source"]:
        source, medium = utm["source"], utm["medium"] or "campaign"
    elif referrer_host and referrer_host != own_host:
        source, medium = referrer_host, "referral"
    else:
        source, medium = "direct", "none"
    return {
        "traffic_source": source[:100],
        "traffic_medium": medium[:100],
        **{f"utm_{key}": value for key, value in utm.items()},
    }


def _occurred_at(value: Any, now: datetime) -> datetime:
    parsed = parse_datetime(value) if isinstance(value, str) else None
    if parsed is None or parsed.tzinfo is None or abs(parsed - now) > CLOCK_SKEW:
        return now
    return parsed


# -- core writes ---------------------------------------------------------------------------------


def _visitor(store: StorefrontSettings, key: str, now: datetime, *, create: bool) -> core.WebsiteVisitor | None:
    visitor = core.WebsiteVisitor.objects.filter(business_id=store.business_id, visitor_key=key).first()
    if visitor is None and create:
        visitor, _ = core.WebsiteVisitor.objects.get_or_create(
            business_id=store.business_id,
            visitor_key=key,
            defaults={"first_seen_at": now, "last_seen_at": now, "is_anonymous": True,
                      "source_metadata": {"source": "storefront"}},
        )
    return visitor


def _session(
    store: StorefrontSettings,
    visitor: core.WebsiteVisitor,
    now: datetime,
    request: Any,
    landing_url: str | None,
    referrer: str | None,
) -> core.WebsiteSession:
    session = (
        core.WebsiteSession.objects.filter(business_id=store.business_id, visitor=visitor)
        .order_by("-started_at", "-id")
        .first()
    )
    last_activity = (session.ended_at or session.started_at) if session else None
    if session is not None and last_activity and now - last_activity <= SESSION_TIMEOUT:
        session.ended_at = max(last_activity, now)
        session.duration_seconds = int((session.ended_at - session.started_at).total_seconds())
        if landing_url:
            session.exit_page_url = landing_url
        session.save(update_fields=["ended_at", "duration_seconds", "exit_page_url", "updated_at"])
        return session

    user_agent = request.headers.get("User-Agent", "")
    own_host = urlsplit(landing_url).hostname if landing_url else None
    return core.WebsiteSession.objects.create(
        business_id=store.business_id,
        visitor=visitor,
        customer_id=visitor.customer_id,
        integration_connection=store.connection,
        external_session_id=f"ws_{secrets.token_hex(8)}",
        landing_page_url=landing_url,
        exit_page_url=landing_url,
        device_type=_device_type(user_agent),
        browser=_browser(user_agent),
        started_at=now,
        ended_at=now,
        duration_seconds=0,
        source_metadata={"source": "storefront", "referrer": referrer},
        **_traffic(landing_url, referrer, own_host),
    )


def _link_customer(visitor: core.WebsiteVisitor, session: core.WebsiteSession, customer_id: int | None) -> int | None:
    """Attach a server-proven customer to the visitor's anonymous history; refuse on conflict."""
    if customer_id is None:
        return visitor.customer_id
    if visitor.customer_id not in (None, customer_id):
        return visitor.customer_id
    if visitor.customer_id is None:
        visitor.customer_id = customer_id
        visitor.is_anonymous = False
        visitor.save(update_fields=["customer", "is_anonymous", "updated_at"])
        core.WebsiteSession.objects.filter(visitor=visitor, customer__isnull=True).update(customer_id=customer_id)
        core.WebsiteEvent.objects.filter(visitor=visitor, customer__isnull=True).update(customer_id=customer_id)
    if session.customer_id is None:
        session.customer_id = customer_id
        session.save(update_fields=["customer", "updated_at"])
    return customer_id


def _product_id(store: StorefrontSettings, slug: Any) -> int | None:
    if not isinstance(slug, str) or not slug:
        return None
    return (
        StorefrontProduct.objects.filter(business_id=store.business_id, slug=slug[:140])
        .values_list("product_id", flat=True)
        .first()
    )


def record(
    store: StorefrontSettings,
    request: Any,
    event_type: str,
    *,
    customer_id: int | None = None,
    product_id: int | None = None,
    order: core.Order | None = None,
    value: Decimal | None = None,
    properties: dict[str, Any] | None = None,
    page_url: str | None = None,
) -> core.WebsiteEvent | None:
    """Record one server-observed event for the visitor in the request cookie (no cookie: no-op)."""
    key = visitor_key_from_request(request)
    if key is None:
        return None
    now = timezone.now()
    with transaction.atomic():
        visitor = _visitor(store, key, now, create=False)
        if visitor is None:
            return None
        session = _session(store, visitor, now, request, None, None)
        linked = _link_customer(visitor, session, customer_id)
        visitor.last_seen_at = now
        visitor.save(update_fields=["last_seen_at", "updated_at"])
        event = core.WebsiteEvent.objects.create(
            session=session,
            visitor=visitor,
            customer_id=linked if linked == customer_id or customer_id is None else None,
            product_id=product_id,
            order=order,
            event_type=event_type,
            page_url=page_url,
            event_value=value,
            currency=store.currency if value is not None else None,
            occurred_at=now,
            properties={"source": "server", **(properties or {})},
        )
        if event_type == "PURCHASE":
            session.is_converted = True
            session.save(update_fields=["is_converted", "updated_at"])
    return event


def record_safely(*args: Any, **kwargs: Any) -> None:
    """Tracking must never break shopping: swallow and log any failure."""
    import logging

    try:
        with transaction.atomic():
            record(*args, **kwargs)
    except Exception:  # pragma: no cover - defensive
        logging.getLogger(__name__).exception("Storefront tracking event failed")


def ingest_batch(store: StorefrontSettings, request: Any, body: Any, customer_id: int | None) -> tuple[int, str]:
    """Validate and store a batch of browser events. Returns (accepted count, visitor key)."""
    if not isinstance(body, dict) or not isinstance(body.get("events"), list):
        raise StorefrontError(400, "VALIDATION_FAILED", "Validation failed.", {"events": ["Must be a list."]})
    events = body["events"]
    if not 1 <= len(events) <= MAX_EVENTS_PER_BATCH:
        raise StorefrontError(
            400, "VALIDATION_FAILED", "Validation failed.", {"events": [f"Send 1 to {MAX_EVENTS_PER_BATCH} events."]}
        )
    for index, event in enumerate(events):
        if not isinstance(event, dict) or event.get("type") not in CLIENT_EVENT_TYPES:
            raise StorefrontError(
                400,
                "VALIDATION_FAILED",
                "Validation failed.",
                {f"events.{index}.type": [f"Must be one of {', '.join(sorted(CLIENT_EVENT_TYPES))}."]},
            )

    key = visitor_key_from_request(request) or new_visitor_key()
    now = timezone.now()
    context = body.get("context") if isinstance(body.get("context"), dict) else {}
    with transaction.atomic():
        visitor = _visitor(store, key, now, create=True)
        first_url = _clean_url(events[0].get("url"))
        session = _session(store, visitor, now, request, first_url, _clean_url(context.get("referrer")))
        linked = _link_customer(visitor, session, customer_id)
        rows = []
        for event in events:
            event_type = CLIENT_EVENT_TYPES[event["type"]]
            properties: dict[str, Any] = {"source": "client"}
            for name in ("query", "categorySlug", "productSlug", "variantId"):
                value = event.get(name)
                if isinstance(value, str) and value:
                    properties[name] = value[:200]
            title = event.get("title")
            rows.append(
                core.WebsiteEvent(
                    session=session,
                    visitor=visitor,
                    customer_id=linked,
                    product_id=_product_id(store, event.get("productSlug")) if event_type == "PRODUCT_VIEW" else None,
                    event_type=event_type,
                    page_url=_clean_url(event.get("url")),
                    page_title=title[:255] if isinstance(title, str) else None,
                    occurred_at=_occurred_at(event.get("occurredAt"), now),
                    properties=properties,
                )
            )
        core.WebsiteEvent.objects.bulk_create(rows)
        visitor.last_seen_at = now
        visitor.save(update_fields=["last_seen_at", "updated_at"])
    return len(rows), key
