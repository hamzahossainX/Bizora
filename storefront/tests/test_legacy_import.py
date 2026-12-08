"""Phase 3: importing the legacy ecommerce/backend database (idempotent, reuses webhook rows)."""

from __future__ import annotations

import hashlib
import json

from django.contrib.auth.hashers import make_password
from django.test import TestCase
from django.utils import timezone

from app import models as core
from app.integrations.storefront.sync import ingest_storefront_webhook
from app.integrations.storefront.webhooks import ensure_connected_storefront
from storefront.models import CustomerAccount, NewsletterSubscriber, StorefrontOrder, StorefrontProduct
from storefront.services.legacy_import import LegacyImporter
from storefront.services.provisioning import load_fixture
from storefront.tests.helpers import StorefrontClient, make_business, reset_throttles

TOKEN = "tok_legacy_1"


def legacy_rows() -> dict[str, list[dict]]:
    store = load_fixture("store.json")
    product = load_fixture("products.json")["items"][0]
    variant = product["variants"][0]
    return {
        "storefront_store_config": [
            {
                "id": 1, "name": "Karughor", "tagline": "t", "currency": "BDT", "locale": "en-BD",
                "support_email": "hello@karughor.bd", "tax_rate_bps": 500, "tax_label": "VAT",
                "max_quantity_per_line": 10, "free_shipping_threshold_amount": 500000,
            }
        ],
        "storefront_shipping_method": [
            {"id": i + 1, "external_id": m["id"], "label": m["label"], "description": m["description"],
             "price_amount": m["price"]["amount"], "free_over_threshold": m["freeOverThreshold"],
             "estimated_min_days": m["estimatedDays"]["min"], "estimated_max_days": m["estimatedDays"]["max"],
             "position": i, "is_active": True}
            for i, m in enumerate(store["shippingMethods"])
        ],
        "storefront_payment_method": [
            {"id": i + 1, "external_id": m["id"], "label": m["label"], "description": m["description"],
             "enabled": m["enabled"], "position": i}
            for i, m in enumerate(store["paymentMethods"])
        ],
        "storefront_country": [{"id": 1, "code": "BD", "name": "Bangladesh", "position": 0}],
        "storefront_home_content": [{"id": 1, "content": json.dumps(load_fixture("home.json"))}],
        "storefront_category": [
            {"id": 1, "public_id": "cat_ceramics", "slug": "ceramics", "name": "Ceramics", "description": "",
             "image": None, "position": 0}
        ],
        "storefront_product": [
            {"id": 1, "public_id": product["id"], "slug": product["slug"], "name": product["name"],
             "subtitle": product["subtitle"], "category_id": 1, "price_amount": product["price"]["amount"],
             "compare_at_amount": None, "badges": json.dumps(product["badges"]),
             "swatches": json.dumps(product["swatches"]), "description": json.dumps(product["description"]),
             "details": json.dumps(product["details"]), "options": json.dumps(product["options"]),
             "default_variant_id": variant["id"], "created_at": "2026-03-01T10:00:00Z", "position": 0,
             "is_active": 1}
        ],
        "storefront_product_image": [
            {"id": 1, "product_id": 1, "media_id": "", "url": "/mock/a.jpg", "alt": "A", "width": 10, "height": 10, "position": 0}
        ],
        "storefront_variant": [
            {"id": 1, "product_id": 1, "public_id": variant["id"], "sku": variant["sku"], "title": variant["title"],
             "options": json.dumps(variant["options"]), "price_amount": variant["price"]["amount"],
             "compare_at_amount": None, "available_quantity": 7, "position": 0}
        ],
        "storefront_customer": [
            {"id": 1, "public_id": "cus_001", "email": "Demo@Aurelo.test", "first_name": "Nadia", "last_name": "Rahman",
             "password": make_password("demo-pass-123"), "is_active": 1, "created_at": "2026-03-14T10:00:00Z"}
        ],
        "storefront_order": [
            {"id": 1, "public_id": "ord_0101", "number": "AUR-100101", "customer_id": 1,
             "confirmation_token_hash": hashlib.sha256(TOKEN.encode()).hexdigest(), "email": "demo@aurelo.test",
             "phone": "+8801712345678",
             "shipping_address": json.dumps({"firstName": "Nadia", "lastName": "Rahman", "line1": "House 12",
                                             "line2": None, "city": "Dhaka", "postalCode": "1209", "countryCode": "BD"}),
             "shipping_method_id": "standard", "shipping_method_label": "Standard delivery",
             "shipping_method_price_amount": 8000, "payment_method_id": "cod", "payment_method_label": "Cash on delivery",
             "note": None, "staff_note": None, "status": "delivered", "payment_status": "paid",
             "placed_at": "2026-08-02T11:20:00Z", "subtotal_amount": 145000, "shipping_amount": 8000,
             "tax_amount": 7650, "total_amount": 160650, "currency": "BDT"}
        ],
        "storefront_order_line": [
            {"id": 1, "order_id": 1, "public_id": "oline_0101_1", "product_slug": product["slug"],
             "product_name": product["name"], "variant_title": variant["title"], "sku": variant["sku"],
             "image": json.dumps({"url": "/mock/a.jpg", "alt": "A", "width": 10, "height": 10}),
             "unit_price_amount": 145000, "quantity": 1, "line_total_amount": 145000, "position": 0}
        ],
        "storefront_newsletter_subscriber": [{"id": 1, "email": "Reader@Example.com"}],
    }


class FakeSource:
    def __init__(self, rows):
        self._rows = rows

    def rows(self, table):
        return [dict(row) for row in self._rows.get(table, [])]


class LegacyImportTests(TestCase):
    def setUp(self):
        reset_throttles()
        self.business = make_business("karughor")
        self.source = FakeSource(legacy_rows())

    def test_import_is_complete_and_idempotent(self):
        first = LegacyImporter(self.business, self.source).run()
        self.assertEqual(first.counts["products"], 1)
        self.assertEqual(first.counts["customers"], 1)
        self.assertEqual(first.counts["orders"], 1)
        LegacyImporter(self.business, self.source).run()

        self.assertEqual(core.Product.objects.filter(business=self.business).count(), 1)
        self.assertEqual(core.Order.objects.filter(business=self.business).count(), 1)
        self.assertEqual(CustomerAccount.objects.filter(business=self.business).count(), 1)
        self.assertEqual(NewsletterSubscriber.objects.filter(business=self.business).count(), 1)

        order = StorefrontOrder.objects.get(business=self.business, number="AUR-100101").order
        self.assertEqual(order.status, "DELIVERED")
        self.assertEqual(order.payment_set.get().status, "PAID")
        self.assertEqual(order.customer_id, CustomerAccount.objects.get().customer_id)
        self.assertEqual(StorefrontProduct.objects.get().product.inventory_quantity, 7)

    def test_dry_run_rolls_back(self):
        LegacyImporter(self.business, self.source).run(dry_run=True)
        self.assertFalse(core.Product.objects.filter(business=self.business).exists())
        from storefront.models import StorefrontSettings

        self.assertFalse(StorefrontSettings.objects.filter(business=self.business).exists())

    def test_imported_customer_keeps_password_and_orders(self):
        LegacyImporter(self.business, self.source).run()
        client = StorefrontClient("karughor")
        signed_in = client.sf_post("/auth/sign-in", {"email": "demo@aurelo.test", "password": "demo-pass-123"})
        self.assertEqual(signed_in.status_code, 200)
        self.assertEqual(signed_in.json()["customer"]["id"], "cus_001")
        orders = client.sf_get("/orders").json()
        self.assertEqual([o["number"] for o in orders["items"]], ["AUR-100101"])
        self.assertEqual(orders["items"][0]["status"], "delivered")
        guest = StorefrontClient("karughor")
        detail = guest.sf_get(f"/orders/AUR-100101?token={TOKEN}").json()
        self.assertEqual(detail["paymentStatus"], "paid")
        self.assertEqual(detail["lines"][0]["productSlug"], "ondo-stoneware-mug")
        self.assertEqual(detail["total"]["amount"], 160650)

    def test_reuses_records_created_by_legacy_webhook(self):
        connection = ensure_connected_storefront(self.business)
        rows = legacy_rows()
        product, variant = rows["storefront_product"][0], rows["storefront_variant"][0]
        events = [
            ("product.upserted", {"externalId": product["public_id"], "name": product["name"], "priceAmount": 145000,
                                  "variants": [{"externalId": variant["public_id"], "sku": variant["sku"],
                                                "title": variant["title"], "priceAmount": 145000, "availableQuantity": 3}]}),
            ("customer.upserted", {"externalId": "cus_001", "email": "demo@aurelo.test", "firstName": "Nadia", "lastName": "Rahman"}),
            ("order.placed", {"externalId": "ord_0101", "number": "AUR-100101", "status": "placed",
                              "customer": {"id": "cus_001", "email": "demo@aurelo.test"},
                              "subtotalAmount": 145000, "shippingAmount": 8000, "taxAmount": 7650, "totalAmount": 160650,
                              "lines": [{"externalProductId": product["public_id"], "sku": variant["sku"], "quantity": 1,
                                         "unitPriceAmount": 145000, "productName": product["name"]}]}),
        ]
        for index, (event_type, data) in enumerate(events):
            ingest_storefront_webhook(
                self.business,
                connection,
                {"event_id": f"evt_{index}", "event_type": event_type, "occurred_at": timezone.now().isoformat(),
                 "data": data, "source": {"external_account_id": connection.external_account_id}},
                raw_digest=f"digest-{index}",
            )
        before = (
            core.Product.objects.filter(business=self.business).count(),
            core.Customer.objects.filter(business=self.business).count(),
            core.Order.objects.filter(business=self.business).count(),
        )
        report = LegacyImporter(self.business, FakeSource(rows)).run()
        after = (
            core.Product.objects.filter(business=self.business).count(),
            core.Customer.objects.filter(business=self.business).count(),
            core.Order.objects.filter(business=self.business).count(),
        )
        self.assertEqual(before, (1, 1, 1))
        self.assertEqual(after, before)
        self.assertEqual(report.counts["orders_reused"], 1)
        item = StorefrontOrder.objects.get().order.orderitem_set.get()
        self.assertEqual(item.metadata["productSlug"], "ondo-stoneware-mug")


class LegacyBackofficeImportTests(TestCase):
    def setUp(self):
        import shutil
        import tempfile

        from django.test import override_settings

        reset_throttles()
        self.business = make_business("karughor")
        self.legacy_media = tempfile.mkdtemp()
        self.bizora_media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.legacy_media, True)
        self.addCleanup(shutil.rmtree, self.bizora_media, True)
        override = override_settings(MEDIA_ROOT=self.bizora_media)
        override.enable()
        self.addCleanup(override.disable)
        import os

        os.makedirs(os.path.join(self.legacy_media, "admin-media"))
        with open(os.path.join(self.legacy_media, "admin-media", "mug.png"), "wb") as handle:
            handle.write(b"\x89PNG-bytes")
        rows = legacy_rows()
        rows["storefront_product_image"][0]["url"] = "/api/store/media/med_0007"
        rows["backoffice_media"] = [
            {"id": 1, "public_id": "med_0007", "file": "admin-media/mug.png", "url": "", "alt": "Mug", "width": 4,
             "height": 3, "content_type": "image/png", "size_bytes": 10, "filename": "mug.png"},
            {"id": 2, "public_id": "med_0008", "file": "admin-media/missing.png", "url": "", "alt": "", "width": 1,
             "height": 1, "content_type": "image/png", "size_bytes": 1, "filename": "missing.png"},
        ]
        rows["backoffice_order_event"] = [
            {"id": 1, "order_id": 1, "occurred_at": "2026-01-02T10:00:00Z", "event_type": "placed",
             "from_status": None, "to_status": "placed", "actor": None, "note": None},
            {"id": 2, "order_id": 1, "occurred_at": "2026-01-03T10:00:00Z", "event_type": "status",
             "from_status": "placed", "to_status": "processing", "actor": "Rahim Uddin", "note": None},
        ]
        rows["backoffice_staff_user"] = [{"id": 1, "email": "admin@aurelo.test", "is_active": 1}]
        self.source = FakeSource(rows)

    def test_media_history_and_staff(self):
        from storefront.models import StorefrontMedia, StorefrontOrderEvent

        report = LegacyImporter(self.business, self.source, media_root=self.legacy_media).run()
        media = StorefrontMedia.objects.get(business=self.business, public_id="med_0007")
        self.assertEqual(media.file.read(), b"\x89PNG-bytes")
        self.assertFalse(StorefrontMedia.objects.filter(public_id="med_0008").exists())
        self.assertTrue(any("med_0008" in w for w in report.warnings))
        self.assertFalse(any("served by the legacy backend" in w for w in report.warnings))
        self.assertTrue(any("staff account" in w for w in report.warnings))
        events = list(StorefrontOrderEvent.objects.values_list("event_type", "to_status", "actor"))
        self.assertEqual(events, [("status", "processing", "Rahim Uddin")])

        LegacyImporter(self.business, self.source, media_root=self.legacy_media).run()
        self.assertEqual(StorefrontOrderEvent.objects.count(), 1)
        self.assertEqual(StorefrontMedia.objects.filter(business=self.business).count(), 1)

    def test_dry_run_copies_no_files(self):
        import os

        LegacyImporter(self.business, self.source, media_root=self.legacy_media).run(dry_run=True)
        self.assertEqual([files for _, _, files in os.walk(self.bizora_media) if files], [])
