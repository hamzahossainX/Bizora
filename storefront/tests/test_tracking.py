"""Phase 7: storefront behaviour feeds Bizora website visitors, sessions, events and funnels."""

from __future__ import annotations

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from app import models as core
from app.business_intelligence.pipeline import default_period
from app.business_intelligence.website import analyze_website_and_funnels
from storefront.services import demo_seed
from storefront.services.tracking import VISITOR_COOKIE
from storefront.tests.helpers import StorefrontClient, make_business, reset_throttles

VARIANT = "var_ondo-stoneware-mug_sand"
ADDRESS = {
    "firstName": "Track",
    "lastName": "Buyer",
    "line1": "Road 1, Block A",
    "line2": None,
    "city": "Dhaka",
    "postalCode": "1212",
    "countryCode": "BD",
}


class TrackingTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.business = make_business("karughor")
        demo_seed.seed(cls.business)

    def setUp(self):
        reset_throttles()
        self.client = StorefrontClient("karughor")

    def send(self, *events, client=None, **context):
        return (client or self.client).sf_post("/events", {"events": list(events), "context": context})

    def test_events_create_visitor_session_and_cookie(self):
        response = self.send(
            {"type": "page_view", "url": "https://shop.example/?utm_source=facebook&utm_campaign=eid", "title": "Home"},
            {"type": "product_view", "url": "https://shop.example/products/ondo-stoneware-mug", "productSlug": "ondo-stoneware-mug"},
            referrer="https://m.facebook.com/",
        )
        self.assertEqual(response.status_code, 202, response.content)
        self.assertEqual(response.json(), {"accepted": 2})
        cookie = response.cookies[VISITOR_COOKIE]
        self.assertTrue(cookie["httponly"])

        visitor = core.WebsiteVisitor.objects.get(business=self.business)
        self.assertEqual(visitor.visitor_key, cookie.value)
        self.assertTrue(visitor.is_anonymous)
        session = core.WebsiteSession.objects.get(visitor=visitor)
        self.assertEqual((session.utm_source, session.utm_campaign, session.traffic_source), ("facebook", "eid", "facebook"))
        self.assertEqual(session.integration_connection_id, self.business.storefront_settings.connection_id)
        events = list(core.WebsiteEvent.objects.filter(visitor=visitor).order_by("id"))
        self.assertEqual([e.event_type for e in events], ["PAGE_VIEW", "PRODUCT_VIEW"])
        self.assertEqual(events[1].product.storefront.slug, "ondo-stoneware-mug")

        # Same browser within 30 minutes: same visitor and session, no new cookie.
        again = self.send({"type": "search", "url": "https://shop.example/search?q=mug", "query": "mug"})
        self.assertNotIn(VISITOR_COOKIE, again.cookies)
        self.assertEqual(core.WebsiteSession.objects.filter(visitor=visitor).count(), 1)

    def test_inactivity_starts_a_new_session(self):
        self.send({"type": "page_view", "url": "https://shop.example/"})
        core.WebsiteSession.objects.update(
            started_at=timezone.now() - timedelta(hours=2), ended_at=timezone.now() - timedelta(hours=1)
        )
        self.send({"type": "page_view", "url": "https://shop.example/"})
        self.assertEqual(core.WebsiteSession.objects.count(), 2)

    def test_validation(self):
        self.assertEqual(self.client.sf_post("/events", {"events": []}).status_code, 400)
        bad = self.send({"type": "purchase", "url": "https://shop.example/"})
        self.assertEqual(bad.status_code, 400)
        self.assertIn("events.0.type", bad.json()["error"]["fields"])
        too_many = self.send(*[{"type": "page_view"}] * 51)
        self.assertEqual(too_many.status_code, 400)
        self.assertFalse(core.WebsiteEvent.objects.exists())

    def test_no_server_events_without_tracking_consent_cookie(self):
        self.client.sf_post("/cart/items", {"variantId": VARIANT, "quantity": 1})
        self.assertFalse(core.WebsiteEvent.objects.exists())
        self.assertFalse(core.WebsiteVisitor.objects.exists())

    def test_full_journey_links_customer_and_reaches_bizora_funnel(self):
        self.send({"type": "product_view", "url": "https://shop.example/products/ondo-stoneware-mug", "productSlug": "ondo-stoneware-mug"})
        self.client.sf_post("/cart/items", {"variantId": VARIANT, "quantity": 1})
        self.send({"type": "begin_checkout", "url": "https://shop.example/checkout"})
        quote = self.client.sf_get("/checkout/quote?shippingMethodId=standard").json()
        placed = self.client.sf_post(
            "/checkout",
            {"email": "track@example.com", "phone": "+8801712345678", "shippingAddress": ADDRESS,
             "shippingMethodId": "standard", "paymentMethodId": "cod", "expectedTotal": quote["total"], "note": None},
            HTTP_IDEMPOTENCY_KEY="track-1",
        )
        self.assertEqual(placed.status_code, 201)

        visitor = core.WebsiteVisitor.objects.get(business=self.business)
        order = core.Order.objects.get(business=self.business)
        self.assertEqual(visitor.customer_id, order.customer_id)
        self.assertFalse(visitor.is_anonymous)
        session = core.WebsiteSession.objects.get(visitor=visitor)
        self.assertTrue(session.is_converted)
        types = list(core.WebsiteEvent.objects.filter(visitor=visitor).order_by("id").values_list("event_type", flat=True))
        self.assertEqual(types, ["PRODUCT_VIEW", "ADD_TO_CART", "BEGIN_CHECKOUT", "PURCHASE"])
        self.assertFalse(core.WebsiteEvent.objects.filter(visitor=visitor, customer__isnull=True).exists())
        purchase = core.WebsiteEvent.objects.get(event_type="PURCHASE")
        self.assertEqual(purchase.order_id, order.id)
        self.assertEqual(purchase.event_value, order.total_amount)

        period_type, start, end = default_period(timezone.now())
        funnel = analyze_website_and_funnels(
            business_id=self.business.id, period_type=period_type, period_start=start, period_end=end
        ).funnel
        self.assertEqual(
            (funnel.total_sessions, funnel.view_sessions, funnel.cart_sessions, funnel.checkout_sessions),
            (1, 1, 1, 1),
        )
        self.assertEqual(funnel.stages[-1].sessions_count, 1)

    def test_sign_in_links_anonymous_history(self):
        self.send({"type": "page_view", "url": "https://shop.example/"})
        self.client.sf_post(
            "/auth/register",
            {"firstName": "Seen", "lastName": "Before", "email": "seen@example.com", "password": "secret-pass-1"},
        )
        visitor = core.WebsiteVisitor.objects.get()
        self.assertIsNotNone(visitor.customer_id)
        self.assertEqual(
            set(core.WebsiteEvent.objects.values_list("event_type", "customer_id")),
            {("PAGE_VIEW", visitor.customer_id), ("SIGNUP", visitor.customer_id)},
        )

    def test_visitor_of_another_customer_is_not_relinked(self):
        self.send({"type": "page_view", "url": "https://shop.example/"})
        credentials = {"email": "first@example.com", "password": "secret-pass-1"}
        self.client.sf_post("/auth/register", {"firstName": "A", "lastName": "A", **credentials})
        first_customer = core.WebsiteVisitor.objects.get().customer_id
        self.client.sf_post("/auth/sign-out")
        self.client.sf_post(
            "/auth/register",
            {"firstName": "B", "lastName": "B", "email": "second@example.com", "password": "secret-pass-1"},
        )
        visitor = core.WebsiteVisitor.objects.get()
        self.assertEqual(visitor.customer_id, first_customer)
        signup_b = core.WebsiteEvent.objects.filter(event_type="SIGNUP").order_by("-id").first()
        self.assertIsNone(signup_b.customer_id)

    def test_cookie_for_another_business_is_not_reused(self):
        other = make_business("other-shop")
        demo_seed.seed(other)
        key = self.send({"type": "page_view", "url": "https://shop.example/"}).cookies[VISITOR_COOKIE].value
        foreign = StorefrontClient("other-shop")
        foreign.cookies[VISITOR_COOKIE] = key
        self.send({"type": "page_view", "url": "https://other.example/"}, client=foreign)
        self.assertEqual(core.WebsiteVisitor.objects.filter(visitor_key=key).count(), 2)
        self.assertEqual(
            set(core.WebsiteVisitor.objects.values_list("business_id", flat=True)), {self.business.id, other.id}
        )
