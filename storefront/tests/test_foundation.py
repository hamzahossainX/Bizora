"""Phase 1: tenant resolution, error envelope, store/home/newsletter endpoints."""

from __future__ import annotations

from django.test import TestCase, override_settings
from django.conf import settings

from storefront.models import NewsletterSubscriber
from storefront.tests.helpers import StorefrontClient, make_business, make_store, reset_throttles


def assert_envelope(test: TestCase, response, status: int, code: str) -> dict:
    test.assertEqual(response.status_code, status, response.content)
    body = response.json()
    test.assertEqual(set(body), {"error"})
    error = body["error"]
    test.assertEqual(set(error), {"code", "message", "fields", "details", "requestId"})
    test.assertEqual(error["code"], code)
    test.assertTrue(error["requestId"])
    return error


class StoreEndpointTests(TestCase):
    def setUp(self):
        reset_throttles()
        self.store = make_store("karughor")
        self.client = StorefrontClient("karughor")

    def test_store_config_matches_contract_shape(self):
        response = self.client.sf_get("/store")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["name"], "Karughor")
        self.assertEqual(body["currency"], "BDT")
        self.assertGreater(len(body["shippingMethods"]), 0)
        self.assertGreater(len(body["paymentMethods"]), 0)
        self.assertEqual(body["freeShippingThreshold"], {"amount": 500000, "currency": "BDT"})
        method = body["shippingMethods"][0]
        self.assertEqual(set(method["price"]), {"amount", "currency"})
        self.assertIsInstance(method["price"]["amount"], int)
        self.assertTrue(response["X-Request-Id"])

    def test_store_uses_business_currency(self):
        self.store.business.currency = "USD"
        self.store.business.save(update_fields=["currency"])
        self.assertEqual(self.client.sf_get("/store").json()["currency"], "USD")

    def test_request_id_is_echoed(self):
        response = self.client.sf_get("/store", HTTP_X_REQUEST_ID="req_fixed")
        self.assertEqual(response["X-Request-Id"], "req_fixed")

    def test_home_content(self):
        body = self.client.sf_get("/content/home").json()
        self.assertTrue(body["hero"]["headline"])
        self.assertGreater(len(body["featuredCategorySlugs"]), 0)

    def test_unknown_route_returns_envelope(self):
        error = assert_envelope(self, self.client.sf_get("/this-route-does-not-exist"), 404, "NOT_FOUND")
        self.assertIsNone(error["fields"])

    def test_newsletter_subscribe_is_idempotent_and_scoped(self):
        for _ in range(2):
            response = self.client.sf_post("/newsletter", {"email": "Reader@Example.com"})
            self.assertEqual(response.status_code, 202)
            self.assertEqual(response.json(), {"status": "subscribed"})
        self.assertEqual(
            list(NewsletterSubscriber.objects.values_list("business_id", "email")),
            [(self.store.business_id, "reader@example.com")],
        )

    def test_newsletter_rejects_invalid_email(self):
        error = assert_envelope(self, self.client.sf_post("/newsletter", {"email": "nope"}), 400, "VALIDATION_FAILED")
        self.assertIn("email", error["fields"])

    def test_non_json_body_is_rejected(self):
        response = self.client.post(
            self.client.prefix + "/newsletter", "email=a@b.co", content_type="application/x-www-form-urlencoded"
        )
        assert_envelope(self, response, 415, "UNSUPPORTED_MEDIA_TYPE")


class TenantIsolationTests(TestCase):
    def setUp(self):
        reset_throttles()
        self.store_a = make_store("store-a")
        self.store_b = make_store("store-b")
        self.store_b.name = "Store B"
        self.store_b.save(update_fields=["name"])

    def test_each_slug_sees_only_its_own_store(self):
        self.assertEqual(StorefrontClient("store-a").sf_get("/store").json()["name"], "Karughor")
        self.assertEqual(StorefrontClient("store-b").sf_get("/store").json()["name"], "Store B")

    def test_unknown_business_is_404(self):
        assert_envelope(self, StorefrontClient("nobody").sf_get("/store"), 404, "NOT_FOUND")

    def test_business_without_storefront_is_404(self):
        make_business("plain")
        assert_envelope(self, StorefrontClient("plain").sf_get("/store"), 404, "NOT_FOUND")

    def test_disabled_storefront_is_404(self):
        self.store_a.enabled = False
        self.store_a.save(update_fields=["enabled"])
        assert_envelope(self, StorefrontClient("store-a").sf_get("/store"), 404, "NOT_FOUND")

    def test_inactive_business_is_404(self):
        business = self.store_a.business
        business.status = "SUSPENDED"
        business.save(update_fields=["status"])
        assert_envelope(self, StorefrontClient("store-a").sf_get("/store"), 404, "NOT_FOUND")


class OriginAndThrottleTests(TestCase):
    def setUp(self):
        reset_throttles()
        make_store("karughor")
        self.client = StorefrontClient("karughor")

    def test_disallowed_origin_is_rejected_for_writes(self):
        config = {**settings.STOREFRONT, "ALLOWED_ORIGINS": ["https://shop.example"]}
        with override_settings(STOREFRONT=config):
            assert_envelope(
                self,
                self.client.sf_post("/newsletter", {"email": "a@b.co"}, HTTP_ORIGIN="https://evil.example"),
                403,
                "FORBIDDEN",
            )
            ok = self.client.sf_post("/newsletter", {"email": "a@b.co"}, HTTP_ORIGIN="https://shop.example")
            self.assertEqual(ok.status_code, 202)
            # Reads and server-side calls without Origin are not affected.
            self.assertEqual(self.client.sf_get("/store", HTTP_ORIGIN="https://evil.example").status_code, 200)
            self.assertEqual(self.client.sf_post("/newsletter", {"email": "c@d.co"}).status_code, 202)

    def test_write_rate_limit_returns_envelope(self):
        rates = {**settings.STOREFRONT["THROTTLE_RATES"], "storefront_write": "2/min"}
        with override_settings(STOREFRONT={**settings.STOREFRONT, "THROTTLE_RATES": rates}):
            for _ in range(2):
                self.assertEqual(self.client.sf_post("/newsletter", {"email": "a@b.co"}).status_code, 202)
            response = self.client.sf_post("/newsletter", {"email": "a@b.co"})
            error = assert_envelope(self, response, 429, "RATE_LIMITED")
            self.assertIn("retryAfterSeconds", error["details"])
            self.assertTrue(response["Retry-After"])


class EnableCommandTests(TestCase):
    def test_enable_is_idempotent_and_creates_connection(self):
        from django.core.management import call_command
        from io import StringIO

        business = make_business("karughor")
        call_command("storefront_enable", business="karughor", stdout=StringIO())
        call_command("storefront_enable", business="karughor", stdout=StringIO())
        store = business.storefront_settings
        self.assertEqual(store.connection.business_id, business.id)
        self.assertEqual(store.connection.channel, "STOREFRONT")
        self.assertEqual(store.shipping_methods.count(), len({m.external_id for m in store.shipping_methods.all()}))
