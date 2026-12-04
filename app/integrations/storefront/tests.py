"""Tests for Karughor storefront webhook signature verification, canonical sync, and BI refresh."""

from __future__ import annotations

from decimal import Decimal
import json
import os
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app import models as m
from app.integrations.models import IntegrationPayload
from app.integrations.storefront.webhooks import sign_payload

User = get_user_model()


class StorefrontWebhookTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.business = m.Business.objects.create(
            name="Karughor Demo",
            slug="karughor-demo",
            currency="BDT",
            timezone="Asia/Dhaka",
        )
        self.owner = User.objects.create_user(username="owner_sf", password="pass-user-123")
        m.BusinessMembership.objects.create(business=self.business, user=self.owner, role="OWNER")
        self.secret = "sf-webhook-test-secret-key"
        self.url = f"/api/v1/businesses/{self.business.pk}/integrations/storefront/webhook/"
        self.status_url = f"/api/v1/businesses/{self.business.pk}/integrations/storefront/status/"

    def _post_signed(self, payload: dict, *, secret: str | None = None, signature_override: str | None = None):
        raw_body = json.dumps(payload).encode("utf-8")
        headers = {}
        sig = signature_override if signature_override is not None else sign_payload(raw_body, secret or self.secret)
        if sig:
            headers["HTTP_X_STOREFRONT_SIGNATURE_256"] = sig
        if payload.get("event_id"):
            headers["HTTP_X_STOREFRONT_EVENT_ID"] = payload["event_id"]
        return self.client.post(self.url, data=raw_body, content_type="application/json", **headers)

    def test_unconfigured_secret_fails_closed_503(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("STOREFRONT_WEBHOOK_SECRET", None)
            os.environ.pop(f"BIZORA_BUSINESS_{self.business.pk}_STOREFRONT_WEBHOOK_SECRET", None)
            res = self._post_signed({"event_id": "evt_unconf", "event_type": "order.placed", "data": {}})
        self.assertEqual(res.status_code, 503)

    def test_invalid_signature_rejected_401(self):
        with patch.dict(os.environ, {"STOREFRONT_WEBHOOK_SECRET": self.secret}):
            res = self._post_signed(
                {"event_id": "evt_bad_sig", "event_type": "order.placed", "data": {}},
                signature_override="sha256=" + "0" * 64,
            )
        self.assertEqual(res.status_code, 401)
        self.assertEqual(IntegrationPayload.objects.count(), 0)

    def test_disconnected_storefront_connection_rejected_403(self):
        source = m.IntegrationSource.objects.create(
            key="storefront",
            name="Karughor Storefront",
            category="ECOMMERCE",
            connection_type="WEBHOOK",
        )
        m.IntegrationConnection.objects.create(
            business=self.business,
            integration_source=source,
            status="DISCONNECTED",
            config={"webhook_secret": self.secret},
        )
        res = self._post_signed(
            {
                "event_id": "evt_disconn",
                "event_type": "customer.upserted",
                "occurred_at": "2026-12-04T03:00:00Z",
                "data": {"externalId": "cust_1", "email": "buyer@karughor.bd"},
            }
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()["code"], "CONNECTION_UNAVAILABLE")

    def test_product_upserted_converts_minor_units_and_persists_variants_and_images(self):
        with patch.dict(os.environ, {"STOREFRONT_WEBHOOK_SECRET": self.secret}):
            res = self._post_signed(
                {
                    "event_id": "evt_prod_1",
                    "event_type": "product.upserted",
                    "occurred_at": "2026-12-04T03:00:00Z",
                    "source": {"store": "Karughor", "external_account_id": "karughor-main"},
                    "data": {
                        "externalId": "prod_001",
                        "slug": "ondo-stoneware-mug",
                        "name": "Ondo Stoneware Mug",
                        "sku": "KAR-MUG-01",
                        "description": "Hand-thrown stoneware mug.",
                        "category": {"name": "Ceramics"},
                        "status": "active",
                        "images": [
                            {"url": "https://cdn.karughor.bd/mug-1.jpg", "alt": "Front view"},
                            {"url": "/mock/products/local-only.jpg", "alt": "Relative fallback"},
                        ],
                        "variants": [
                            {
                                "externalId": "var_001_sand",
                                "title": "Sand / 350ml",
                                "sku": "KAR-MUG-SAND",
                                "priceAmount": 145000,
                                "availableQuantity": 12,
                            },
                            {
                                "externalId": "var_001_ink",
                                "title": "Ink / 350ml",
                                "sku": "KAR-MUG-INK",
                                "priceAmount": 155000,
                                "availableQuantity": 8,
                            },
                        ],
                    },
                }
            )
        self.assertEqual(res.status_code, 201)
        product = m.Product.objects.get(business=self.business, name="Ondo Stoneware Mug")
        self.assertEqual(product.price, Decimal("1450.00"))
        self.assertEqual(product.inventory_quantity, 20)
        self.assertEqual(product.category, "Ceramics")
        self.assertEqual(product.image_url, "https://cdn.karughor.bd/mug-1.jpg")
        # Relative local image is skipped safely without failing URLValidator
        self.assertEqual(m.ProductImage.objects.filter(product=product).count(), 1)
        self.assertEqual(m.ProductVariant.objects.filter(product=product).count(), 2)
        ink = m.ProductVariant.objects.get(product=product, sku="KAR-MUG-INK")
        self.assertEqual(ink.price, Decimal("1550.00"))
        self.assertEqual(ink.inventory_quantity, 8)

    def test_order_placed_syncs_order_payment_customer_and_bi_metrics_with_idempotency(self):
        now_iso = timezone.now().replace(microsecond=0).isoformat()
        order_payload = {
            "event_id": "evt_ord_201",
            "event_type": "order.placed",
            "occurred_at": now_iso,
            "source": {"store": "Karughor", "external_account_id": "karughor-main"},
            "data": {
                "externalId": "ord_0201",
                "number": "KGH-100201",
                "status": "placed",
                "paymentStatus": "paid",
                "paymentMethodId": "bkash",
                "paymentMethodLabel": "bKash",
                "shippingMethodId": "standard",
                "shippingMethodLabel": "Standard delivery",
                "currency": "BDT",
                "email": "Rafi@Example.com",
                "phone": "01711223344",
                "subtotalAmount": 290000,
                "shippingAmount": 8000,
                "taxAmount": 14900,
                "totalAmount": 312900,
                "placedAt": now_iso,
                "shippingAddress": {
                    "firstName": "Rafi",
                    "lastName": "Ahmed",
                    "line1": "House 12, Road 4, Banani",
                    "city": "Dhaka",
                    "countryCode": "BD",
                },
                "lines": [
                    {
                        "externalProductId": "prod_001",
                        "productName": "Ondo Stoneware Mug",
                        "variantTitle": "Sand",
                        "sku": "KAR-MUG-SAND",
                        "quantity": 2,
                        "unitPriceAmount": 145000,
                        "lineTotalAmount": 290000,
                    }
                ],
            },
        }
        with patch.dict(os.environ, {"STOREFRONT_WEBHOOK_SECRET": self.secret}):
            res1 = self._post_signed(order_payload)
            res2 = self._post_signed(order_payload)

        self.assertEqual(res1.status_code, 201)
        self.assertEqual(res1.json()["status"], "created")
        self.assertEqual(res2.status_code, 200)
        self.assertEqual(res2.json()["status"], "duplicate")

        self.assertEqual(m.Order.objects.filter(business=self.business).count(), 1)
        order = m.Order.objects.get(business=self.business, order_number="KGH-100201")
        self.assertEqual(order.subtotal, Decimal("2900.00"))
        self.assertEqual(order.shipping_amount, Decimal("80.00"))
        self.assertEqual(order.tax_amount, Decimal("149.00"))
        self.assertEqual(order.total_amount, Decimal("3129.00"))
        self.assertEqual(order.status, "CONFIRMED")

        customer = order.customer
        self.assertIsNotNone(customer)
        self.assertEqual(customer.display_name, "Rafi Ahmed")
        self.assertTrue(
            m.CustomerContact.objects.filter(
                customer=customer, contact_type="EMAIL", normalized_value="rafi@example.com"
            ).exists()
        )
        self.assertTrue(
            m.CustomerContact.objects.filter(
                customer=customer, contact_type="PHONE", normalized_value="+8801711223344"
            ).exists()
        )

        payment = m.Payment.objects.get(order=order)
        self.assertEqual(payment.payment_method, "MOBILE_BANKING")
        self.assertEqual(payment.status, "PAID")
        self.assertEqual(payment.amount, Decimal("3129.00"))

        # MetricSnapshots for BI/Overview should be refreshed immediately
        revenue_snap = (
            m.MetricSnapshot.objects.filter(
                business=self.business, metric__key="bi.metric.revenue_gross.v1"
            )
            .order_by("-calculated_at", "-id")
            .first()
        )
        self.assertIsNotNone(revenue_snap)
        self.assertEqual(revenue_snap.value, Decimal("3129.000000"))

        orders_snap = (
            m.MetricSnapshot.objects.filter(
                business=self.business, metric__key="bi.metric.sales_total_orders.v1"
            )
            .order_by("-calculated_at", "-id")
            .first()
        )
        self.assertIsNotNone(orders_snap)
        self.assertEqual(orders_snap.value, Decimal("1.000000"))

        # Conflicting retry with same event_id must 409
        conflicting = {**order_payload, "data": {**order_payload["data"], "totalAmount": 999900}}
        with patch.dict(os.environ, {"STOREFRONT_WEBHOOK_SECRET": self.secret}):
            conflict_res = self._post_signed(conflicting)
        self.assertEqual(conflict_res.status_code, 409)
        self.assertEqual(conflict_res.json()["code"], "IDEMPOTENCY_CONFLICT")

    def test_order_status_changed_steps_cleanly_and_ignores_stale_events(self):
        with patch.dict(os.environ, {"STOREFRONT_WEBHOOK_SECRET": self.secret}):
            placed = self._post_signed(
                {
                    "event_id": "evt_ord_301",
                    "event_type": "order.placed",
                    "occurred_at": "2026-12-04T03:00:00Z",
                    "data": {
                        "externalId": "ord_0301",
                        "number": "KGH-100301",
                        "status": "placed",
                        "paymentStatus": "pending",
                        "paymentMethodId": "cod",
                        "subtotalAmount": 100000,
                        "shippingAmount": 8000,
                        "taxAmount": 5400,
                        "totalAmount": 113400,
                        "email": "cod@karughor.bd",
                        "phone": "01811223344",
                        "lines": [{"productName": "Linen Throw", "quantity": 1, "unitPriceAmount": 100000, "lineTotalAmount": 100000}],
                    },
                }
            )
            self.assertEqual(placed.status_code, 201)

            # placed -> processing steps CONFIRMED -> PROCESSING directly
            updated = self._post_signed(
                {
                    "event_id": "evt_ord_301_proc",
                    "event_type": "order.status_changed",
                    "occurred_at": "2026-12-04T03:10:00Z",
                    "data": {
                        "externalId": "ord_0301",
                        "status": "processing",
                        "paymentStatus": "paid",
                    },
                }
            )
            self.assertEqual(updated.status_code, 200)

            # Older stale event must not revert state
            stale = self._post_signed(
                {
                    "event_id": "evt_ord_301_stale",
                    "event_type": "order.status_changed",
                    "occurred_at": "2026-12-04T03:05:00Z",
                    "data": {
                        "externalId": "ord_0301",
                        "status": "cancelled",
                    },
                }
            )
            self.assertEqual(stale.status_code, 200)

        order = m.Order.objects.get(business=self.business, external_order_id="ord_0301")
        self.assertEqual(order.status, "PROCESSING")
        self.assertEqual(m.Payment.objects.get(order=order).status, "PAID")
        history_statuses = list(
            m.OrderStatusHistory.objects.filter(order=order).order_by("id").values_list("to_status", flat=True)
        )
        self.assertEqual(history_statuses, ["CONFIRMED", "PROCESSING"])

    def test_authenticated_status_endpoint_returns_connection_and_logs(self):
        with patch.dict(os.environ, {"STOREFRONT_WEBHOOK_SECRET": self.secret}):
            self._post_signed(
                {
                    "event_id": "evt_cust_1",
                    "event_type": "customer.upserted",
                    "occurred_at": "2026-12-04T03:00:00Z",
                    "source": {"store": "Karughor", "external_account_id": "karughor-main"},
                    "data": {"externalId": "cust_55", "email": "nadia@karughor.bd", "firstName": "Nadia"},
                }
            )
        self.client.force_authenticate(user=self.owner)
        res = self.client.get(self.status_url)
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["connected"])
        self.assertEqual(body["store_name"], "Karughor")
        self.assertEqual(len(body["recent_logs"]), 1)
