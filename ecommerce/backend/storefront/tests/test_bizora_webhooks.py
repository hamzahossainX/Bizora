"""Tests for Karughor transactional outbox and Bizora HMAC webhook delivery."""

from __future__ import annotations

import hashlib
import hmac
import io
import json
import urllib.error
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth.hashers import make_password
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from backoffice.constants import ORDER_STATUS_TRANSITIONS
from backoffice.models import StaffUser
from storefront.models import Category, Order, OutboxEvent, Product, Variant
from storefront.services.webhooks import (
    deliver_outbox_event,
    enqueue_outbox_event,
    sign_payload,
)


class OutboxEmissionTests(TestCase):
    @classmethod
    def setUpTestData(cls) -> None:
        call_command("seed_storefront")
        cls.admin = StaffUser.objects.create(
            public_id="stf_webhook_admin",
            email="webhook-admin@karughor.bd",
            name="Webhook Admin",
            role=StaffUser.ROLE_ADMIN,
            password=make_password("admin-pass-123"),
        )

    def setUp(self) -> None:
        self.client = APIClient()
        self.variant = Variant.objects.get(public_id="var_ondo-stoneware-mug_sand")
        OutboxEvent.objects.all().delete()

    def _sign_in_admin(self) -> None:
        resp = self.client.post(
            "/v1/admin/auth/sign-in",
            {"email": "webhook-admin@karughor.bd", "password": "admin-pass-123"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)

    def test_customer_registration_enqueues_customer_upserted(self) -> None:
        resp = self.client.post(
            "/v1/auth/register",
            {
                "email": "rafi@example.com",
                "password": "secure-password-123",
                "firstName": "Rafi",
                "lastName": "Ahmed",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 201)

        event = OutboxEvent.objects.get(event_type="customer.upserted")
        self.assertEqual(event.status, OutboxEvent.STATUS_PENDING)
        self.assertEqual(event.aggregate_type, "customer")
        envelope = event.payload
        self.assertEqual(envelope["event_id"], event.event_id)
        self.assertEqual(envelope["source"]["store"], "Karughor")
        self.assertEqual(envelope["data"]["email"], "rafi@example.com")
        self.assertEqual(envelope["data"]["displayName"], "Rafi Ahmed")

    def test_checkout_enqueues_order_placed(self) -> None:
        initial_qty = self.variant.available_quantity
        self.client.post(
            "/v1/cart/items",
            {"variantId": self.variant.public_id, "quantity": 2},
            format="json",
        )
        quote = self.client.get("/v1/checkout/quote?shippingMethodId=standard").json()

        resp = self.client.post(
            "/v1/checkout",
            {
                "email": "buyer@karughor.bd",
                "phone": "+8801712345678",
                "shippingAddress": {
                    "firstName": "Nadia",
                    "lastName": "Karim",
                    "line1": "House 14, Road 6",
                    "line2": None,
                    "city": "Dhaka",
                    "postalCode": "1212",
                    "countryCode": "BD",
                },
                "shippingMethodId": quote["shippingMethodId"],
                "paymentMethodId": "cod",
                "expectedTotal": quote["total"],
                "note": "Leave at gate",
            },
            format="json",
            HTTP_IDEMPOTENCY_KEY="outbox-order-key-1",
        )
        self.assertEqual(resp.status_code, 201)
        order_body = resp.json()["order"]

        event = OutboxEvent.objects.get(event_type="order.placed")
        self.assertEqual(event.aggregate_type, "order")
        self.assertEqual(event.aggregate_id, order_body["id"])
        data = event.payload["data"]
        self.assertEqual(data["number"], order_body["number"])
        self.assertEqual(data["currency"], quote["total"]["currency"])
        self.assertEqual(data["totalAmount"], quote["total"]["amount"])
        self.assertEqual(len(data["lines"]), 1)
        self.assertEqual(data["lines"][0]["externalProductId"], self.variant.product.public_id)
        self.assertEqual(data["lines"][0]["quantity"], 2)

        self.variant.refresh_from_db()
        self.assertEqual(self.variant.available_quantity, initial_qty - 2)

        prod_event = OutboxEvent.objects.get(
            event_type="product.upserted", aggregate_id=self.variant.product.public_id
        )
        matching_var = next(
            v
            for v in prod_event.payload["data"]["variants"]
            if v["externalId"] == self.variant.public_id
        )
        self.assertEqual(matching_var["availableQuantity"], initial_qty - 2)

    def test_cancelling_order_restocks_and_enqueues_product_upserted(self) -> None:
        self._sign_in_admin()
        initial_qty = self.variant.available_quantity
        self.client.post(
            "/v1/cart/items",
            {"variantId": self.variant.public_id, "quantity": 3},
            format="json",
        )
        quote = self.client.get("/v1/checkout/quote?shippingMethodId=standard").json()
        order_resp = self.client.post(
            "/v1/checkout",
            {
                "email": "cancel@karughor.bd",
                "phone": "+8801712345678",
                "shippingAddress": {
                    "firstName": "Tariq",
                    "lastName": "Islam",
                    "line1": "Road 8",
                    "line2": None,
                    "city": "Dhaka",
                    "postalCode": "1212",
                    "countryCode": "BD",
                },
                "shippingMethodId": quote["shippingMethodId"],
                "paymentMethodId": "cod",
                "expectedTotal": quote["total"],
            },
            format="json",
            HTTP_IDEMPOTENCY_KEY="cancel-restock-key-1",
        )
        self.assertEqual(order_resp.status_code, 201)
        order_number = order_resp.json()["order"]["number"]
        OutboxEvent.objects.all().delete()

        detail = self.client.get(f"/v1/admin/orders/{order_number}").json()
        cancel_resp = self.client.patch(
            f"/v1/admin/orders/{order_number}",
            {"status": "cancelled", "expectedUpdatedAt": detail["updatedAt"]},
            format="json",
        )
        self.assertEqual(cancel_resp.status_code, 200)
        self.variant.refresh_from_db()
        self.assertEqual(self.variant.available_quantity, initial_qty)

        status_event = OutboxEvent.objects.get(event_type="order.status_changed")
        self.assertEqual(status_event.payload["data"]["status"], "cancelled")
        restock_event = OutboxEvent.objects.get(
            event_type="product.upserted", aggregate_id=self.variant.product.public_id
        )
        matching_var = next(
            v
            for v in restock_event.payload["data"]["variants"]
            if v["externalId"] == self.variant.public_id
        )
        self.assertEqual(matching_var["availableQuantity"], initial_qty)

    @override_settings(STOREFRONT_PUBLIC_BASE_URL="https://shop.karughor.bd")
    def test_backoffice_product_and_inventory_enqueue_product_upserted(self) -> None:
        self._sign_in_admin()
        category = Category.objects.first()
        self.assertIsNotNone(category)

        create_resp = self.client.post(
            "/v1/admin/products",
            {
                "name": "Rajshahi Silk Cushion",
                "slug": "rajshahi-silk-cushion",
                "subtitle": "Handwoven cover",
                "categoryId": category.public_id,
                "description": ["Loomed by artisans in Rajshahi."],
                "isActive": True,
                "options": [],
                "variants": [
                    {
                        "sku": "KRG-SILK-01",
                        "options": {},
                        "price": {"amount": 250000, "currency": "USD"},
                        "availableQuantity": 18,
                    }
                ],
                "images": [],
            },
            format="json",
        )
        self.assertEqual(create_resp.status_code, 201)
        created = create_resp.json()

        create_event = OutboxEvent.objects.get(
            event_type="product.upserted", aggregate_id=created["id"]
        )
        self.assertEqual(create_event.payload["data"]["sku"], "KRG-SILK-01")
        self.assertEqual(create_event.payload["data"]["status"], "active")
        self.assertEqual(create_event.payload["data"]["variants"][0]["availableQuantity"], 18)

        # Toggle inactive
        status_resp = self.client.patch(
            f"/v1/admin/products/{created['id']}/status",
            {"isActive": False},
            format="json",
        )
        self.assertEqual(status_resp.status_code, 200)
        latest_status_event = OutboxEvent.objects.filter(
            event_type="product.upserted", aggregate_id=created["id"]
        ).latest("id")
        self.assertEqual(latest_status_event.payload["data"]["status"], "inactive")

        # Adjust inventory
        variant_id = created["variants"][0]["id"]
        inv_resp = self.client.post(
            "/v1/admin/inventory/adjust",
            {"changes": [{"variantId": variant_id, "availableQuantity": 7}]},
            format="json",
        )
        self.assertEqual(inv_resp.status_code, 200)
        latest_inv_event = OutboxEvent.objects.filter(
            event_type="product.upserted", aggregate_id=created["id"]
        ).latest("id")
        self.assertEqual(latest_inv_event.payload["data"]["variants"][0]["availableQuantity"], 7)

    def test_backoffice_order_status_change_enqueues_only_on_status_or_payment_change(self) -> None:
        self._sign_in_admin()
        order = Order.objects.filter(status__in=["placed", "processing", "shipped"]).first()
        self.assertIsNotNone(order)
        OutboxEvent.objects.all().delete()

        order_detail = self.client.get(f"/v1/admin/orders/{order.number}").json()

        # Staff note only should NOT enqueue a status-changed webhook
        note_resp = self.client.patch(
            f"/v1/admin/orders/{order.number}",
            {
                "staffNote": "Customer asked for afternoon call.",
                "expectedUpdatedAt": order_detail["updatedAt"],
            },
            format="json",
        )
        self.assertEqual(note_resp.status_code, 200)
        self.assertEqual(OutboxEvent.objects.filter(event_type="order.status_changed").count(), 0)

        # Status change MUST enqueue order.status_changed
        target_status = ORDER_STATUS_TRANSITIONS[order.status][0]
        status_resp = self.client.patch(
            f"/v1/admin/orders/{order.number}",
            {
                "status": target_status,
                "staffNote": "Dispatched to hub.",
                "expectedUpdatedAt": note_resp.json()["updatedAt"],
            },
            format="json",
        )
        self.assertEqual(status_resp.status_code, 200)
        event = OutboxEvent.objects.get(
            event_type="order.status_changed", aggregate_id=order.public_id
        )
        self.assertEqual(event.payload["data"]["status"], target_status)
        self.assertEqual(event.payload["data"]["note"], "Dispatched to hub.")

    @override_settings(
        BIZORA_WEBHOOK_URL="https://bizora.local/api/v1/businesses/1/integrations/storefront/webhook/",
        BIZORA_WEBHOOK_SECRET="top-secret-hmac",
    )
    def test_post_commit_best_effort_failure_keeps_checkout_green(self) -> None:
        self.client.post(
            "/v1/cart/items",
            {"variantId": self.variant.public_id, "quantity": 1},
            format="json",
        )
        quote = self.client.get("/v1/checkout/quote?shippingMethodId=standard").json()

        with patch("storefront.services.webhooks.urllib.request.urlopen") as mock_open:
            mock_open.side_effect = urllib.error.URLError("connection refused")
            with self.captureOnCommitCallbacks(execute=True):
                resp = self.client.post(
                    "/v1/checkout",
                    {
                        "email": "resilient@karughor.bd",
                        "phone": "+8801712345678",
                        "shippingAddress": {
                            "firstName": "Amina",
                            "lastName": "Begum",
                            "line1": "Road 12",
                            "line2": None,
                            "city": "Dhaka",
                            "postalCode": "1209",
                            "countryCode": "BD",
                        },
                        "shippingMethodId": quote["shippingMethodId"],
                        "paymentMethodId": "cod",
                        "expectedTotal": quote["total"],
                    },
                    format="json",
                    HTTP_IDEMPOTENCY_KEY="outbox-resilient-key",
                )

        self.assertEqual(resp.status_code, 201)
        event = OutboxEvent.objects.get(event_type="order.placed")
        self.assertEqual(event.status, OutboxEvent.STATUS_PENDING)
        self.assertEqual(event.attempts, 1)
        self.assertIn("URLError", event.last_error)


class OutboxDeliveryTests(TestCase):
    @override_settings(
        BIZORA_WEBHOOK_URL="https://bizora.local/webhook/",
        BIZORA_WEBHOOK_SECRET="shared-secret-xyz",
        BIZORA_WEBHOOK_MAX_ATTEMPTS=3,
    )
    def test_hmac_signing_retry_backoff_and_eventual_delivery(self) -> None:
        event = enqueue_outbox_event(
            event_type="customer.upserted",
            aggregate_type="customer",
            aggregate_id="cus_001",
            data={"externalId": "cus_001", "email": "test@karughor.bd"},
            dispatch_on_commit=False,
        )
        captured: list[tuple[bytes, dict[str, str]]] = []

        def flaky_sender(url: str, body: bytes, headers: dict[str, str], timeout: int):
            captured.append((body, headers))
            if len(captured) == 1:
                return 503, "Service Unavailable"
            return 202, '{"status":"processed"}'

        first_ok = deliver_outbox_event(event, sender=flaky_sender)
        self.assertFalse(first_ok)
        event.refresh_from_db()
        self.assertEqual(event.status, OutboxEvent.STATUS_PENDING)
        self.assertEqual(event.attempts, 1)
        self.assertGreater(event.next_attempt_at, timezone.now())

        raw_body, headers = captured[0]
        expected_sig = (
            "sha256="
            + hmac.new(b"shared-secret-xyz", raw_body, hashlib.sha256).hexdigest()
        )
        self.assertEqual(headers["X-Storefront-Signature-256"], expected_sig)
        self.assertEqual(sign_payload(raw_body, "shared-secret-xyz"), expected_sig)
        self.assertEqual(headers["X-Storefront-Event-Id"], event.event_id)
        self.assertEqual(headers["X-Storefront-Delivery-Attempt"], "1")

        second_ok = deliver_outbox_event(event, sender=flaky_sender)
        self.assertTrue(second_ok)
        event.refresh_from_db()
        self.assertEqual(event.status, OutboxEvent.STATUS_DELIVERED)
        self.assertEqual(event.attempts, 2)
        self.assertIsNotNone(event.delivered_at)
        self.assertEqual(event.last_error, "")
        self.assertEqual(captured[1][1]["X-Storefront-Delivery-Attempt"], "2")

    @override_settings(
        BIZORA_WEBHOOK_URL="https://bizora.local/webhook/",
        BIZORA_WEBHOOK_SECRET="shared-secret-xyz",
        BIZORA_WEBHOOK_MAX_ATTEMPTS=2,
    )
    def test_marks_failed_after_max_attempts_or_permanent_4xx(self) -> None:
        event_retry = enqueue_outbox_event(
            event_type="order.status_changed",
            aggregate_type="order",
            aggregate_id="ord_1",
            data={"externalId": "ord_1", "status": "shipped"},
            dispatch_on_commit=False,
        )
        always_500 = lambda *_args: (500, "internal error")
        self.assertFalse(deliver_outbox_event(event_retry, sender=always_500))
        self.assertFalse(deliver_outbox_event(event_retry, sender=always_500))
        event_retry.refresh_from_db()
        self.assertEqual(event_retry.status, OutboxEvent.STATUS_FAILED)
        self.assertEqual(event_retry.attempts, 2)

        event_bad = enqueue_outbox_event(
            event_type="order.status_changed",
            aggregate_type="order",
            aggregate_id="ord_2",
            data={"externalId": "ord_2", "status": "bad"},
            dispatch_on_commit=False,
        )
        bad_400 = lambda *_args: (400, "Invalid payload")
        self.assertFalse(deliver_outbox_event(event_bad, sender=bad_400))
        event_bad.refresh_from_db()
        self.assertEqual(event_bad.status, OutboxEvent.STATUS_FAILED)
        self.assertEqual(event_bad.attempts, 1)

    @override_settings(
        BIZORA_WEBHOOK_URL="https://bizora.local/webhook/",
        BIZORA_WEBHOOK_SECRET="shared-secret-xyz",
    )
    def test_flush_bizora_outbox_command_respects_schedule_and_delivers(self) -> None:
        due = enqueue_outbox_event(
            event_type="customer.upserted",
            aggregate_type="customer",
            aggregate_id="cus_due",
            data={"externalId": "cus_due", "email": "due@karughor.bd"},
            dispatch_on_commit=False,
        )
        future = enqueue_outbox_event(
            event_type="customer.upserted",
            aggregate_type="customer",
            aggregate_id="cus_future",
            data={"externalId": "cus_future", "email": "future@karughor.bd"},
            dispatch_on_commit=False,
        )
        future.next_attempt_at = timezone.now() + timedelta(minutes=10)
        future.save(update_fields=["next_attempt_at"])

        class FakeResponse:
            status = 200

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self, _n: int = -1) -> bytes:
                return json.dumps({"status": "processed"}).encode("utf-8")

        out = io.StringIO()
        with patch("storefront.services.webhooks.urllib.request.urlopen", return_value=FakeResponse()):
            call_command("flush_bizora_outbox", stdout=out)

        due.refresh_from_db()
        future.refresh_from_db()
        self.assertEqual(due.status, OutboxEvent.STATUS_DELIVERED)
        self.assertEqual(future.status, OutboxEvent.STATUS_PENDING)
        self.assertIn("processed=1 delivered=1", out.getvalue())
