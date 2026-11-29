"""Tests for staff authentication and back office APIs."""

from __future__ import annotations

import json
import tempfile
from io import BytesIO

from django.contrib.auth.hashers import make_password
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from PIL import Image
from rest_framework.test import APIRequestFactory

from backoffice.auth import StaffPrincipal, require_admin, require_staff
from backoffice.models import Media, StaffLoginAttempt, StaffSession, StaffUser
from storefront.errors import StorefrontError
from storefront.models import (
    Category,
    Customer,
    HomeContent,
    NewsletterSubscriber,
    Order,
    Product,
    ProductImage,
    ShippingMethod,
    Variant,
)


class StaffAuthTests(TestCase):
    def setUp(self) -> None:
        self.admin = StaffUser.objects.create(
            public_id="stf_001",
            email="admin@aurelo.test",
            name="Rahim Uddin",
            role=StaffUser.ROLE_ADMIN,
            password=make_password("admin-pass-123"),
        )
        self.viewer = StaffUser.objects.create(
            public_id="stf_002",
            email="viewer@aurelo.test",
            name="Mitu Akter",
            role=StaffUser.ROLE_VIEWER,
            password=make_password("viewer-pass-123"),
        )
        self.client = Client()

    def sign_in(self, email: str = "admin@aurelo.test", password: str = "admin-pass-123"):
        return self.client.post(
            reverse("admin-sign-in"),
            data=json.dumps({"email": email, "password": password}),
            content_type="application/json",
        )

    def test_sign_in_returns_staff_and_cookie(self) -> None:
        response = self.sign_in()
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(
            body["staff"],
            {
                "id": "stf_001",
                "email": "admin@aurelo.test",
                "name": "Rahim Uddin",
                "role": "admin",
                "lastSignInAt": body["staff"]["lastSignInAt"],
            },
        )
        self.assertIsNotNone(body["staff"]["lastSignInAt"])
        cookie = response.cookies["aur_admin_session"]
        self.assertEqual(cookie["httponly"], True)
        self.assertEqual(cookie["samesite"], "Lax")
        self.assertEqual(cookie["max-age"], 43200)
        self.assertTrue(StaffSession.objects.filter(staff=self.admin).exists())

    def test_invalid_credentials_are_rate_limited(self) -> None:
        for _ in range(5):
            response = self.sign_in(password="wrong-pass")
            self.assertEqual(response.status_code, 401)
            self.assertEqual(response.json()["error"]["code"], "INVALID_CREDENTIALS")
        self.assertEqual(StaffLoginAttempt.objects.filter(successful=False).count(), 5)

        response = self.sign_in()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json()["error"]["code"], "RATE_LIMITED")
        self.assertEqual(response["Retry-After"], "60")

    def test_me_requires_staff_session(self) -> None:
        response = self.client.get(reverse("admin-me"))
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["error"]["code"], "UNAUTHENTICATED")

        self.sign_in()
        response = self.client.get(reverse("admin-me"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["staff"]["email"], "admin@aurelo.test")

    def test_sign_out_revokes_session(self) -> None:
        self.sign_in()
        self.assertEqual(StaffSession.objects.filter(revoked_at__isnull=True).count(), 1)

        response = self.client.post(reverse("admin-sign-out"))
        self.assertEqual(response.status_code, 204)
        self.assertEqual(StaffSession.objects.filter(revoked_at__isnull=False).count(), 1)
        self.assertEqual(self.client.get(reverse("admin-me")).status_code, 401)

    def test_meta_matches_contract(self) -> None:
        self.sign_in()
        response = self.client.get(reverse("admin-meta"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["maxUploadBytes"], 5242880)
        self.assertEqual(
            body["allowedImageTypes"], ["image/jpeg", "image/png", "image/webp"]
        )
        self.assertEqual(body["maxImagesPerProduct"], 12)
        self.assertEqual(body["badges"], ["new", "sale", "bestseller"])
        self.assertEqual(body["orderStatusTransitions"]["placed"], ["processing", "cancelled"])
        self.assertEqual(body["paymentStatusTransitions"]["pending"], ["paid"])

    def test_require_admin_rejects_viewer(self) -> None:
        request = APIRequestFactory().get("/v1/admin/meta")
        request.user = StaffPrincipal(self.viewer)
        self.assertEqual(require_staff(request), self.viewer)
        with self.assertRaises(StorefrontError) as raised:
            require_admin(request)
        self.assertEqual(raised.exception.status_code, 403)
        self.assertEqual(raised.exception.code, "FORBIDDEN")


class AdminReadApiTests(TestCase):
    @classmethod
    def setUpTestData(cls) -> None:
        call_command("seed_storefront")

    def setUp(self) -> None:
        self.client = Client()
        response = self.client.post(
            reverse("admin-sign-in"),
            data=json.dumps({"email": "admin@aurelo.test", "password": "admin-pass-123"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)

    def test_dashboard(self) -> None:
        for range_value, expected_days in (("7d", 7), ("30d", 30), ("90d", 90)):
            response = self.client.get(reverse("admin-dashboard"), {"range": range_value})
            self.assertEqual(response.status_code, 200)
            body = response.json()
            self.assertEqual(body["range"], range_value)
            self.assertEqual(len(body["series"]), expected_days)
            self.assertEqual(body["revenue"]["currency"], "BDT")

    def test_products(self) -> None:
        response = self.client.get(reverse("admin-products"), {"pageSize": 5})
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertGreater(len(body["items"]), 0)
        self.assertEqual(body["page"], 1)
        first = body["items"][0]
        self.assertIn("mediaId", first["image"] or {"mediaId": "med_0001"})
        self.assertIn("updatedAt", first)

        response = self.client.get(reverse("admin-product-detail", args=["prod_001"]))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["id"], "prod_001")
        self.assertGreater(len(body["variants"]), 0)
        self.assertTrue(body["storefrontUrl"].startswith("/products/"))

    def test_categories_inventory_media(self) -> None:
        response = self.client.get(reverse("admin-categories"))
        self.assertEqual(response.status_code, 200)
        self.assertGreater(len(response.json()["items"]), 0)

        response = self.client.get(reverse("admin-inventory"), {"pageSize": 5})
        self.assertEqual(response.status_code, 200)
        self.assertGreater(len(response.json()["items"]), 0)

        response = self.client.get(reverse("admin-media"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["pageSize"], 25)

    def test_orders(self) -> None:
        response = self.client.get(reverse("admin-orders"), {"pageSize": 5})
        self.assertEqual(response.status_code, 200)
        self.assertGreater(len(response.json()["items"]), 0)

        order = Order.objects.first()
        response = self.client.get(reverse("admin-order-detail", args=[order.number]))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["number"], order.number)
        self.assertGreater(len(body["lines"]), 0)
        self.assertEqual(body["history"], [])
        self.assertIn("updatedAt", body)

    def test_customers(self) -> None:
        response = self.client.get(reverse("admin-customers"), {"pageSize": 5})
        self.assertEqual(response.status_code, 200)
        self.assertGreater(len(response.json()["items"]), 0)

        customer = Customer.objects.first()
        response = self.client.get(reverse("admin-customer-detail", args=[customer.public_id]))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["id"], customer.public_id)
        self.assertIsInstance(body["newsletterSubscribed"], bool)

    def test_content_settings_newsletter(self) -> None:
        response = self.client.get(reverse("admin-home-content"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["hero"]["headline"])
        self.assertGreater(len(body["featuredCategorySlugs"]), 0)
        self.assertIn("updatedAt", body)

        response = self.client.get(reverse("admin-settings"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["store"]["name"])
        self.assertGreater(len(body["shippingMethods"]), 0)
        self.assertGreater(len(body["paymentMethods"]), 0)
        self.assertIn("updatedAt", body)

        response = self.client.get(reverse("admin-newsletter"))
        self.assertEqual(response.status_code, 200)
        self.assertIn("totalItems", response.json())

    def test_read_requires_staff(self) -> None:
        anonymous = Client()
        response = anonymous.get(reverse("admin-products"))
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["error"]["code"], "UNAUTHENTICATED")


class AdminWriteApiTests(TestCase):
    @classmethod
    def setUpTestData(cls) -> None:
        call_command("seed_storefront")
        Media.objects.create(
            public_id="med_test",
            url="/mock/test.png",
            alt="Test",
            width=800,
            height=600,
            content_type="image/png",
            size_bytes=1024,
            filename="test.png",
        )

    def setUp(self) -> None:
        self.client = Client()
        response = self.client.post(
            reverse("admin-sign-in"),
            data=json.dumps({"email": "admin@aurelo.test", "password": "admin-pass-123"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)

    def _send(self, method: str, name: str, body=None, args=None, client=None):
        client = client or self.client
        url = reverse(name, args=args or [])
        if body is None:
            return getattr(client, method)(url)
        return getattr(client, method)(
            url, data=json.dumps(body), content_type="application/json"
        )

    def _product_input(self, slug: str, **overrides) -> dict:
        data = {
            "name": "Contract Product",
            "slug": slug,
            "subtitle": "Contract testing",
            "description": ["Test product"],
            "categoryId": "cat_ceramics",
            "details": [],
            "badges": [],
            "isActive": True,
            "options": [],
            "variants": [
                {
                    "sku": f"SKU-{slug}",
                    "options": {},
                    "price": {"amount": 1250, "currency": "BDT"},
                    "compareAtPrice": None,
                    "availableQuantity": 7,
                }
            ],
            "images": [{"mediaId": "med_test", "alt": "Product image"}],
        }
        data.update(overrides)
        return data

    def test_product_create_update_stale_write_and_archive(self) -> None:
        response = self._send("post", "admin-products", self._product_input("contract-one"))
        self.assertEqual(response.status_code, 201, response.content)
        created = response.json()
        self.assertEqual(created["slug"], "contract-one")
        self.assertEqual(created["images"][0]["mediaId"], "med_test")
        self.assertEqual(created["variants"][0]["title"], "Default")

        update_input = self._product_input("contract-one", name="Contract Product Updated")
        update_input["variants"][0]["id"] = created["variants"][0]["id"]
        update_input["expectedUpdatedAt"] = created["updatedAt"]
        response = self._send(
            "patch", "admin-product-detail", update_input, args=[created["id"]]
        )
        self.assertEqual(response.status_code, 200, response.content)
        updated = response.json()
        self.assertIn("Updated", updated["name"])

        stale_input = dict(update_input)
        stale_input["expectedUpdatedAt"] = "2020-01-01T00:00:00.000Z"
        response = self._send(
            "patch", "admin-product-detail", stale_input, args=[created["id"]]
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "STALE_WRITE")

        response = self._send(
            "patch",
            "admin-product-status",
            {"isActive": False, "expectedUpdatedAt": updated["updatedAt"]},
            args=[created["id"]],
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["isActive"], False)
        self.assertFalse(Product.objects.get(public_id=created["id"]).is_active)

    def test_product_duplicate_slug_and_sku(self) -> None:
        first = self._send("post", "admin-products", self._product_input("contract-dup")).json()
        response = self._send("post", "admin-products", self._product_input("contract-dup"))
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "SLUG_TAKEN")

        duplicate_sku = self._product_input("contract-other")
        duplicate_sku["variants"][0]["sku"] = first["variants"][0]["sku"]
        response = self._send("post", "admin-products", duplicate_sku)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "SKU_TAKEN")

    def test_category_create_update_reorder_and_delete(self) -> None:
        response = self._send(
            "post",
            "admin-categories",
            {
                "name": "Test Cat",
                "slug": "test-cat",
                "description": "A test category",
                "imageMediaId": "med_test",
            },
        )
        self.assertEqual(response.status_code, 201, response.content)
        created = response.json()
        self.assertEqual(created["image"]["mediaId"], "med_test")

        response = self._send(
            "patch",
            "admin-category-detail",
            {
                "name": "Renamed Cat",
                "slug": "test-cat",
                "description": "A test category",
                "imageMediaId": "med_test",
                "expectedUpdatedAt": "2020-01-01T00:00:00.000Z",
            },
            args=[created["id"]],
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "STALE_WRITE")

        response = self._send(
            "patch",
            "admin-category-detail",
            {
                "name": "Renamed Cat",
                "slug": "test-cat",
                "description": "A test category",
                "imageMediaId": "med_test",
                "expectedUpdatedAt": created["updatedAt"],
            },
            args=[created["id"]],
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["name"], "Renamed Cat")

        categories = self.client.get(reverse("admin-categories")).json()["items"]
        ids = [item["id"] for item in categories]
        response = self._send("post", "admin-category-reorder", {"ids": list(reversed(ids))})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["items"][0]["id"], ids[-1])
        self.assertEqual(response.json()["items"][0]["position"], 0)

        response = self._send("delete", "admin-category-detail", args=[created["id"]])
        self.assertEqual(response.status_code, 204)

        nonempty_id = Category.objects.get(slug="ceramics").public_id
        response = self._send("delete", "admin-category-detail", args=[nonempty_id])
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "CATEGORY_NOT_EMPTY")

    def test_inventory_adjust(self) -> None:
        response = self.client.get(reverse("admin-inventory"), {"pageSize": 5})
        row = response.json()["items"][0]
        new_quantity = row["availableQuantity"] + 2
        response = self._send(
            "post",
            "admin-inventory-adjust",
            {
                "changes": [
                    {
                        "variantId": row["variantId"],
                        "availableQuantity": new_quantity,
                    }
                ]
            },
        )
        self.assertEqual(response.status_code, 200, response.content)
        items = response.json()["items"]
        self.assertTrue(any(item["variantId"] == row["variantId"] for item in items))
        self.assertEqual(
            Variant.objects.get(public_id=row["variantId"]).available_quantity, new_quantity
        )

        response = self._send(
            "post",
            "admin-inventory-adjust",
            {"changes": [{"variantId": "var_missing", "availableQuantity": 1}]},
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"]["code"], "VARIANT_NOT_FOUND")

    def test_order_status_note_and_transitions(self) -> None:
        order = Order.objects.first()
        order.status = Order.STATUS_PLACED
        order.payment_status = Order.PAYMENT_PENDING
        order.save()
        current = self.client.get(reverse("admin-order-detail", args=[order.number])).json()

        response = self._send(
            "patch",
            "admin-order-detail",
            {
                "status": "processing",
                "staffNote": "Packing now",
                "expectedUpdatedAt": current["updatedAt"],
            },
            args=[order.number],
        )
        self.assertEqual(response.status_code, 200, response.content)
        updated = response.json()
        self.assertEqual(updated["status"], "processing")
        self.assertEqual(updated["staffNote"], "Packing now")
        self.assertIn("status", [event["type"] for event in updated["history"]])
        self.assertIn("note", [event["type"] for event in updated["history"]])

        response = self._send(
            "patch",
            "admin-order-detail",
            {"status": "delivered", "expectedUpdatedAt": "2020-01-01T00:00:00.000Z"},
            args=[order.number],
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "STALE_WRITE")

        response = self._send(
            "patch",
            "admin-order-detail",
            {"status": "delivered", "expectedUpdatedAt": updated["updatedAt"]},
            args=[order.number],
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "INVALID_TRANSITION")

    def test_cancel_order_restocks_variant(self) -> None:
        order = Order.objects.first()
        order.status = Order.STATUS_PLACED
        order.save()
        line = order.lines.first()
        variant = Variant.objects.filter(sku=line.sku).first()
        self.assertIsNotNone(variant)
        before = variant.available_quantity
        current = self.client.get(reverse("admin-order-detail", args=[order.number])).json()

        response = self._send(
            "patch",
            "admin-order-detail",
            {"status": "cancelled", "expectedUpdatedAt": current["updatedAt"]},
            args=[order.number],
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            Variant.objects.get(pk=variant.pk).available_quantity, before + line.quantity
        )

    def test_home_content_update_and_stale_write(self) -> None:
        current = self.client.get(reverse("admin-home-content")).json()
        body = {
            "hero": {
                "eyebrow": current["hero"]["eyebrow"],
                "headline": current["hero"]["headline"],
                "subheadline": current["hero"]["subheadline"],
                "imageMediaId": "med_test",
                "imageAlt": "New hero alt",
                "cta": current["hero"]["cta"],
            },
            "featuredCategorySlugs": current["featuredCategorySlugs"],
            "editorial": {
                "eyebrow": current["editorial"]["eyebrow"],
                "headline": current["editorial"]["headline"],
                "body": current["editorial"]["body"],
                "imageMediaId": "med_test",
                "imageAlt": "New editorial alt",
                "cta": current["editorial"]["cta"],
            },
            "values": current["values"],
            "expectedUpdatedAt": current["updatedAt"],
        }
        response = self._send("patch", "admin-home-content", body)
        self.assertEqual(response.status_code, 200, response.content)
        updated = response.json()
        self.assertEqual(updated["hero"]["image"]["alt"], "New hero alt")
        self.assertEqual(updated["hero"]["image"]["mediaId"], "med_test")

        stale_body = dict(body)
        stale_body["expectedUpdatedAt"] = "2020-01-01T00:00:00.000Z"
        response = self._send("patch", "admin-home-content", stale_body)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "STALE_WRITE")

    def test_settings_writes(self) -> None:
        current = self.client.get(reverse("admin-settings")).json()
        store_body = dict(current["store"])
        store_body["name"] = "Aurelo Updated"
        store_body["expectedUpdatedAt"] = current["updatedAt"]
        response = self._send("patch", "admin-settings-store", store_body)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["store"]["name"], "Aurelo Updated")

        shipping_body = {
            "id": "test-express",
            "label": "Test Express",
            "description": "Fast delivery",
            "price": {"amount": 500, "currency": "BDT"},
            "freeOverThreshold": False,
            "estimatedDays": {"min": 1, "max": 2},
            "isActive": True,
        }
        response = self._send("post", "admin-shipping-methods", shipping_body)
        self.assertEqual(response.status_code, 201, response.content)
        self.assertTrue(
            any(
                method["id"] == "test-express"
                for method in response.json()["shippingMethods"]
            )
        )

        response = self._send(
            "patch",
            "admin-shipping-method-detail",
            {**shipping_body, "isActive": False},
            args=["test-express"],
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(
            next(
                method["isActive"]
                for method in response.json()["shippingMethods"]
                if method["id"] == "test-express"
            )
        )

        response = self._send("delete", "admin-shipping-method-detail", args=["test-express"])
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(
            any(
                method["id"] == "test-express"
                for method in response.json()["shippingMethods"]
            )
        )
        self.assertTrue(ShippingMethod.objects.filter(external_id="test-express").count() == 0)

        payment = current["paymentMethods"][0]
        response = self._send(
            "patch",
            "admin-payment-method-detail",
            {"enabled": payment["enabled"]},
            args=[payment["id"]],
        )
        self.assertEqual(response.status_code, 200, response.content)

    def test_viewer_writes_are_forbidden(self) -> None:
        viewer_client = Client()
        response = viewer_client.post(
            reverse("admin-sign-in"),
            data=json.dumps(
                {"email": "viewer@aurelo.test", "password": "viewer-pass-123"}
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        response = self._send(
            "post",
            "admin-categories",
            {
                "name": "Forbidden Cat",
                "slug": "forbidden-cat",
                "description": "Forbidden",
                "imageMediaId": None,
            },
            client=viewer_client,
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], "FORBIDDEN")


class MediaApiTests(TestCase):
    @classmethod
    def setUpTestData(cls) -> None:
        call_command("seed_storefront")

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls._media_dir = tempfile.TemporaryDirectory(prefix="aurelo-media-tests-")

    @classmethod
    def tearDownClass(cls) -> None:
        super().tearDownClass()
        cls._media_dir.cleanup()

    def setUp(self) -> None:
        media_settings = override_settings(MEDIA_ROOT=self._media_dir.name)
        media_settings.enable()
        self.addCleanup(media_settings.disable)

        self.client = Client()
        response = self.client.post(
            reverse("admin-sign-in"),
            data=json.dumps({"email": "admin@aurelo.test", "password": "admin-pass-123"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)

    @staticmethod
    def _png(width: int = 4, height: int = 3) -> bytes:
        buffer = BytesIO()
        Image.new("RGB", (width, height), (200, 120, 80)).save(buffer, format="PNG")
        return buffer.getvalue()

    def test_upload_update_delete_and_serve_media(self) -> None:
        data = self._png()
        upload = SimpleUploadedFile("pixel.png", data, content_type="image/png")
        response = self.client.post(
            reverse("admin-media"), {"file": upload, "alt": "Contract Alt"}
        )
        self.assertEqual(response.status_code, 201, response.content)
        created = response.json()
        self.assertTrue(created["id"].startswith("med_"))
        self.assertEqual(created["url"], f"/api/store/media/{created['id']}")
        self.assertEqual(created["alt"], "Contract Alt")
        self.assertEqual(created["width"], 4)
        self.assertEqual(created["height"], 3)
        self.assertEqual(created["contentType"], "image/png")
        self.assertEqual(created["sizeBytes"], len(data))
        self.assertEqual(created["filename"], "pixel.png")
        self.assertEqual(created["usage"], [])

        anonymous = Client()
        for url in (created["url"], f"/v1/media/{created['id']}"):
            served = anonymous.get(url)
            self.assertEqual(served.status_code, 200)
            self.assertEqual(served["Content-Type"], "image/png")
            self.assertEqual(b"".join(served.streaming_content), data)

        response = self.client.patch(
            reverse("admin-media-detail", args=[created["id"]]),
            data=json.dumps({"alt": "New Contract Alt"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["alt"], "New Contract Alt")

        response = self.client.delete(reverse("admin-media-detail", args=[created["id"]]))
        self.assertEqual(response.status_code, 204)
        self.assertFalse(Media.objects.filter(public_id=created["id"]).exists())
        self.assertEqual(anonymous.get(created["url"]).status_code, 404)

    def test_upload_validation_errors(self) -> None:
        response = self.client.post(reverse("admin-media"), {})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "VALIDATION_FAILED")
        self.assertIn("file", response.json()["error"]["fields"])

        large = SimpleUploadedFile(
            "large.png", b"x" * (5 * 1024 * 1024 + 1), content_type="image/png"
        )
        response = self.client.post(reverse("admin-media"), {"file": large})
        self.assertEqual(response.status_code, 413)
        body = response.json()["error"]
        self.assertEqual(body["code"], "FILE_TOO_LARGE")
        self.assertEqual(body["details"]["maxUploadBytes"], 5242880)

        wrong_type = SimpleUploadedFile("notes.txt", b"hello", content_type="text/plain")
        response = self.client.post(reverse("admin-media"), {"file": wrong_type})
        self.assertEqual(response.status_code, 415)
        body = response.json()["error"]
        self.assertEqual(body["code"], "UNSUPPORTED_FILE_TYPE")
        self.assertEqual(body["details"]["allowed"], ["image/jpeg", "image/png", "image/webp"])

        broken = SimpleUploadedFile("broken.png", b"not-an-image", content_type="image/png")
        response = self.client.post(reverse("admin-media"), {"file": broken})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "VALIDATION_FAILED")

    def test_delete_media_in_use_is_rejected(self) -> None:
        media = Media.objects.create(
            public_id="med_in_use",
            url="/mock/in-use.png",
            alt="In use",
            width=10,
            height=10,
            content_type="image/png",
            size_bytes=10,
            filename="in-use.png",
        )
        category = Category.objects.first()
        category.image = {
            "mediaId": media.public_id,
            "url": media.url,
            "alt": media.alt,
            "width": media.width,
            "height": media.height,
        }
        category.save(update_fields=["image", "updated_at"])

        response = self.client.delete(reverse("admin-media-detail", args=[media.public_id]))
        self.assertEqual(response.status_code, 409)
        body = response.json()["error"]
        self.assertEqual(body["code"], "MEDIA_IN_USE")
        self.assertTrue(
            any(item["kind"] == "category" for item in body["details"]["usage"])
        )
        self.assertTrue(Media.objects.filter(public_id=media.public_id).exists())

    def test_viewer_media_writes_are_forbidden(self) -> None:
        viewer_client = Client()
        response = viewer_client.post(
            reverse("admin-sign-in"),
            data=json.dumps(
                {"email": "viewer@aurelo.test", "password": "viewer-pass-123"}
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)

        upload = SimpleUploadedFile("pixel.png", self._png(), content_type="image/png")
        response = viewer_client.post(reverse("admin-media"), {"file": upload})
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], "FORBIDDEN")

        response = viewer_client.delete(reverse("admin-media-detail", args=["med_0001"]))
        self.assertEqual(response.status_code, 403)


class SeedBackofficeDataTests(TestCase):
    @classmethod
    def setUpTestData(cls) -> None:
        call_command("seed_storefront", "--reset")

    def test_seed_populates_backoffice_demo_data(self) -> None:
        self.assertTrue(
            StaffUser.objects.filter(
                email="admin@aurelo.test", role=StaffUser.ROLE_ADMIN
            ).exists()
        )
        self.assertTrue(
            StaffUser.objects.filter(
                email="viewer@aurelo.test", role=StaffUser.ROLE_VIEWER
            ).exists()
        )
        self.assertGreaterEqual(Media.objects.count(), 1)
        self.assertTrue(Media.objects.filter(public_id="med_0001").exists())
        self.assertGreaterEqual(NewsletterSubscriber.objects.count(), 4)

        image = ProductImage.objects.exclude(media_id="").first()
        self.assertIsNotNone(image)
        category = Category.objects.exclude(image__isnull=True).first()
        self.assertIn("mediaId", category.image or {})
        home = HomeContent.objects.first()
        self.assertIn("mediaId", home.content["hero"]["image"])

        response = Client().post(
            reverse("admin-sign-in"),
            data=json.dumps({"email": "admin@aurelo.test", "password": "admin-pass-123"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
