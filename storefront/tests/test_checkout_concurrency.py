"""Two shoppers racing for the last unit: exactly one order, no negative stock (PostgreSQL row locks)."""

from __future__ import annotations

import threading

from django.db import connection
from django.test import TransactionTestCase

from app import models as core
from storefront.models import StorefrontOrder, StorefrontVariant
from storefront.services import demo_seed
from storefront.tests.helpers import StorefrontClient, make_business, reset_throttles

VARIANT = "var_ondo-stoneware-mug_sand"


class CheckoutConcurrencyTests(TransactionTestCase):
    def setUp(self):
        reset_throttles()
        self.business = make_business("karughor")
        demo_seed.seed(self.business)
        self.variant = StorefrontVariant.objects.get(business=self.business, public_id=VARIANT)
        core.ProductVariant.objects.filter(pk=self.variant.variant_id).update(inventory_quantity=1)

    def _prepared_client(self):
        client = StorefrontClient("karughor")
        client.sf_post("/cart/items", {"variantId": VARIANT, "quantity": 1})
        quote = client.sf_get("/checkout/quote?shippingMethodId=standard").json()
        payload = {
            "email": "racer@example.com",
            "phone": "+8801712345678",
            "shippingAddress": {
                "firstName": "Race",
                "lastName": "Buyer",
                "line1": "Road 1, Block A",
                "line2": None,
                "city": "Dhaka",
                "postalCode": "1212",
                "countryCode": "BD",
            },
            "shippingMethodId": "standard",
            "paymentMethodId": "cod",
            "expectedTotal": quote["total"],
            "note": None,
        }
        return client, payload

    def test_last_unit_is_sold_once(self):
        if connection.vendor != "postgresql":
            self.skipTest("Row-level locking needs PostgreSQL")
        prepared = [self._prepared_client() for _ in range(2)]
        barrier = threading.Barrier(len(prepared))
        results: list[tuple[int, str | None]] = []

        def place(index):
            client, payload = prepared[index]
            barrier.wait()
            try:
                response = client.sf_post("/checkout", payload, HTTP_IDEMPOTENCY_KEY=f"race-{index}")
                body = response.json()
                results.append((response.status_code, (body.get("error") or {}).get("code")))
            finally:
                connection.close()

        threads = [threading.Thread(target=place, args=(i,)) for i in range(len(prepared))]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        self.assertEqual(sorted(status for status, _ in results), [201, 409], results)
        self.assertIn((409, "OUT_OF_STOCK"), results)
        self.assertEqual(StorefrontOrder.objects.count(), 1)
        self.variant.variant.refresh_from_db()
        self.assertEqual(self.variant.variant.inventory_quantity, 0)
