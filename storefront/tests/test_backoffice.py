"""Phase 8: storefront back office on Bizora (staff auth, catalog, stock, orders, media, settings)."""

from __future__ import annotations

import shutil
import struct
import tempfile
import zlib

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from app import models as core
from storefront.backoffice.media import image_dimensions
from storefront.models import AdminSession, StorefrontOrder, StorefrontProduct, StorefrontVariant
from storefront.services import demo_seed
from storefront.tests.helpers import StorefrontClient, make_business, reset_throttles

VARIANT = "var_ondo-stoneware-mug_sand"
ADDRESS = {
    "firstName": "Admin",
    "lastName": "Test",
    "line1": "Road 1, Block A",
    "line2": None,
    "city": "Dhaka",
    "postalCode": "1212",
    "countryCode": "BD",
}


def png(width: int, height: int) -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    raw = b"".join(b"\x00" + b"\x00\x00\x00" * width for _ in range(height))
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def make_user(email: str, password: str = "staff-pass-123"):
    return get_user_model().objects.create_user(username=email, email=email, password=password, first_name="Staff")


class BackofficeTestCase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.business = make_business("karughor")
        demo_seed.seed(cls.business)
        demo_seed.seed_staff(cls.business)
        cls.store = cls.business.storefront_settings

    def setUp(self):
        reset_throttles()
        self.media_dir = tempfile.mkdtemp()
        self.media_override = override_settings(MEDIA_ROOT=self.media_dir)
        self.media_override.enable()
        self.admin = self.signed_in("admin@aurelo.test", "admin-pass-123")

    def tearDown(self):
        self.media_override.disable()
        shutil.rmtree(self.media_dir, ignore_errors=True)

    def signed_in(self, email: str, password: str, slug: str = "karughor") -> StorefrontClient:
        client = StorefrontClient(slug)
        response = client.sf_post("/admin/auth/sign-in", {"email": email, "password": password})
        self.assertEqual(response.status_code, 200, response.content)
        return client

    def place_order(self, key: str = "admin-order-1") -> str:
        shopper = StorefrontClient("karughor")
        shopper.sf_post("/cart/items", {"variantId": VARIANT, "quantity": 2})
        quote = shopper.sf_get("/checkout/quote?shippingMethodId=standard").json()
        response = shopper.sf_post(
            "/checkout",
            {"email": "buyer@example.com", "phone": "+8801712345678", "shippingAddress": ADDRESS,
             "shippingMethodId": "standard", "paymentMethodId": "cod", "expectedTotal": quote["total"], "note": None},
            HTTP_IDEMPOTENCY_KEY=key,
        )
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()["order"]["number"]

    def canonical_stock(self, variant_public_id: str = VARIANT) -> int:
        return StorefrontVariant.objects.select_related("variant").get(public_id=variant_public_id).variant.inventory_quantity


class StaffAuthTests(BackofficeTestCase):
    def test_roles_come_from_business_membership(self):
        me = self.admin.sf_get("/admin/auth/me").json()["staff"]
        self.assertEqual((me["email"], me["role"]), ("admin@aurelo.test", "admin"))
        viewer = self.signed_in("viewer@aurelo.test", "viewer-pass-123")
        self.assertEqual(viewer.sf_get("/admin/auth/me").json()["staff"]["role"], "viewer")
        forbidden = viewer.sf_post("/admin/categories", {"name": "X", "slug": "x"})
        self.assertEqual((forbidden.status_code, forbidden.json()["error"]["code"]), (403, "FORBIDDEN"))

    def test_superusers_need_membership_and_operators_are_viewers(self):
        get_user_model().objects.create_superuser("root@example.com", "root@example.com", "staff-pass-123")
        root = StorefrontClient().sf_post("/admin/auth/sign-in", {"email": "root@example.com", "password": "staff-pass-123"})
        self.assertEqual(root.status_code, 401)  # SEC-001
        operator = make_user("operator@example.com")
        core.BusinessMembership.objects.create(business=self.business, user=operator, role="OPERATOR")
        client = self.signed_in("operator@example.com", "staff-pass-123")
        self.assertEqual(client.sf_get("/admin/auth/me").json()["staff"]["role"], "viewer")

    def test_session_cookie_is_httponly(self):
        response = StorefrontClient().sf_post("/admin/auth/sign-in", {"email": "admin@aurelo.test", "password": "admin-pass-123"})
        cookie = response.cookies["aur_admin_session"]
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "Lax")
        self.assertFalse(AdminSession.objects.filter(token_hash=cookie.value).exists())  # stored hashed

    def test_users_without_membership_cannot_sign_in(self):
        make_user("outsider@example.com")
        other = make_business("other-shop")
        member_elsewhere = make_user("elsewhere@example.com")
        core.BusinessMembership.objects.create(business=other, user=member_elsewhere, role="OWNER")
        for email in ("outsider@example.com", "elsewhere@example.com", "nobody@example.com"):
            response = StorefrontClient().sf_post("/admin/auth/sign-in", {"email": email, "password": "staff-pass-123"})
            self.assertEqual((response.status_code, response.json()["error"]["code"]), (401, "INVALID_CREDENTIALS"))
        wrong = StorefrontClient().sf_post("/admin/auth/sign-in", {"email": "admin@aurelo.test", "password": "nope"})
        self.assertEqual(wrong.status_code, 401)

    def test_revoked_membership_and_sign_out_end_access(self):
        self.assertEqual(self.admin.sf_get("/admin/auth/me").status_code, 200)
        core.BusinessMembership.objects.filter(user__username="admin@aurelo.test").update(is_active=False)
        self.assertEqual(self.admin.sf_get("/admin/auth/me").status_code, 401)
        core.BusinessMembership.objects.filter(user__username="admin@aurelo.test").update(is_active=True)
        self.assertEqual(self.admin.sf_post("/admin/auth/sign-out").status_code, 204)
        self.assertEqual(self.admin.sf_get("/admin/auth/me").status_code, 401)

    def test_session_is_bound_to_its_business(self):
        other = make_business("other-shop")
        demo_seed.seed(other)
        demo_seed.seed_staff(other)
        foreign = StorefrontClient("other-shop")
        foreign.cookies = self.admin.cookies
        self.assertEqual(foreign.sf_get("/admin/auth/me").status_code, 401)

    def test_anonymous_reads_and_unknown_routes(self):
        self.assertEqual(StorefrontClient().sf_get("/admin/products").status_code, 401)
        unknown = self.admin.sf_get("/admin/nope")
        self.assertEqual((unknown.status_code, unknown.json()["error"]["code"]), (404, "NOT_FOUND"))

    def test_sign_in_is_rate_limited(self):
        client = StorefrontClient()
        for _ in range(5):
            client.sf_post("/admin/auth/sign-in", {"email": "admin@aurelo.test", "password": "wrong"})
        blocked = client.sf_post("/admin/auth/sign-in", {"email": "admin@aurelo.test", "password": "admin-pass-123"})
        self.assertEqual(blocked.status_code, 429)
        # Customer sign-in attempts are counted separately.
        customer = StorefrontClient().sf_post("/auth/sign-in", {"email": "admin@aurelo.test", "password": "x"})
        self.assertEqual(customer.status_code, 401)


class CatalogTests(BackofficeTestCase):
    def product_input(self, **overrides):
        data = {
            "name": "Admin Bowl",
            "slug": "admin-bowl",
            "subtitle": "Made in the back office",
            "categoryId": "cat_ceramics",
            "description": ["A bowl."],
            "details": [{"label": "Material", "value": "Clay"}],
            "badges": ["new"],
            "isActive": True,
            "options": [{"name": "Colour", "values": [{"label": "Sand"}, {"label": "Ink"}]}],
            "variants": [
                {"sku": "ADM-BWL-SND", "options": {"Colour": "Sand"}, "price": {"amount": 125000, "currency": "BDT"},
                 "compareAtPrice": None, "availableQuantity": 7},
                {"sku": "ADM-BWL-INK", "options": {"Colour": "Ink"}, "price": {"amount": 135000, "currency": "BDT"},
                 "compareAtPrice": None, "availableQuantity": 0},
            ],
            "images": [],
        }
        data.update(overrides)
        return data

    def test_create_writes_canonical_product_and_variants(self):
        response = self.admin.sf_post("/admin/products", self.product_input())
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        listing = StorefrontProduct.objects.select_related("product").get(public_id=body["id"])
        product = listing.product
        self.assertEqual((product.name, str(product.price), product.inventory_quantity), ("Admin Bowl", "1250.00", 7))
        variants = core.ProductVariant.objects.filter(product=product).order_by("sku")
        self.assertEqual([(v.sku, str(v.price)) for v in variants], [("ADM-BWL-INK", "1350.00"), ("ADM-BWL-SND", "1250.00")])
        self.assertEqual(product.category, "Ceramics")
        self.assertTrue(core.DomainAudit.objects.filter(business=self.business, action="storefront.product.created").exists())
        # Visible in the shop straight away.
        shop = StorefrontClient().sf_get("/products/admin-bowl")
        self.assertEqual(shop.status_code, 200)
        self.assertEqual(shop.json()["price"]["amount"], 125000)

    def test_update_stale_write_and_archive(self):
        created = self.admin.sf_post("/admin/products", self.product_input()).json()
        variants = [
            {"id": v["id"], "sku": v["sku"], "options": v["options"], "price": v["price"],
             "compareAtPrice": None, "availableQuantity": v["availableQuantity"]}
            for v in created["variants"]
        ][:1]
        variants[0]["price"] = {"amount": 99000, "currency": "BDT"}
        update = self.product_input(
            name="Admin Bowl II", options=[{"name": "Colour", "values": [{"label": "Sand"}]}], variants=variants,
            expectedUpdatedAt=created["updatedAt"],
        )
        response = self.admin.sf_patch(f"/admin/products/{created['id']}", update)
        self.assertEqual(response.status_code, 200, response.content)
        updated = response.json()
        self.assertEqual((updated["name"], len(updated["variants"])), ("Admin Bowl II", 1))
        self.assertEqual(updated["variants"][0]["id"], created["variants"][0]["id"])
        self.assertEqual(updated["createdAt"], created["createdAt"])
        removed = core.ProductVariant.objects.get(sku="ADM-BWL-INK")
        self.assertEqual(removed.status, "ARCHIVED")  # kept for order history, no longer sold

        stale = self.admin.sf_patch(f"/admin/products/{created['id']}", {**update, "expectedUpdatedAt": "2020-01-01T00:00:00Z"})
        self.assertEqual((stale.status_code, stale.json()["error"]["code"]), (409, "STALE_WRITE"))
        self.assertIn("current", stale.json()["error"]["details"])

        archived = self.admin.sf_patch(
            f"/admin/products/{created['id']}/status", {"isActive": False, "expectedUpdatedAt": updated["updatedAt"]}
        )
        self.assertFalse(archived.json()["isActive"])
        self.assertEqual(StorefrontClient().sf_get("/products/admin-bowl").status_code, 404)
        listing = StorefrontProduct.objects.select_related("product").get(public_id=created["id"])
        self.assertEqual(listing.product.status, "ACTIVE")  # canonical product is untouched

    def test_unique_slug_and_sku(self):
        taken_slug = self.admin.sf_post("/admin/products", self.product_input(slug="ondo-stoneware-mug"))
        self.assertEqual(taken_slug.json()["error"]["code"], "SLUG_TAKEN")
        existing_sku = StorefrontVariant.objects.select_related("variant").get(public_id=VARIANT).variant.sku
        data = self.product_input()
        data["variants"][0]["sku"] = existing_sku
        taken_sku = self.admin.sf_post("/admin/products", data)
        self.assertEqual(taken_sku.json()["error"]["code"], "SKU_TAKEN")
        self.assertIn("variants.0.sku", taken_sku.json()["error"]["fields"])

    def test_list_filters_and_sorts(self):
        body = self.admin.sf_get("/admin/products?sort=price-asc&pageSize=5").json()
        prices = [item["price"]["amount"] for item in body["items"]]
        self.assertEqual(prices, sorted(prices))
        self.assertGreater(body["totalItems"], 5)
        search = self.admin.sf_get("/admin/products?q=ondo").json()
        self.assertTrue(all("ondo" in item["slug"] for item in search["items"]))

    def test_inventory_adjust_updates_canonical_stock(self):
        response = self.admin.sf_post("/admin/inventory/adjust", {"changes": [{"variantId": VARIANT, "availableQuantity": 42}]})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["items"][0]["availableQuantity"], 42)
        self.assertEqual(self.canonical_stock(), 42)
        missing = self.admin.sf_post("/admin/inventory/adjust", {"changes": [{"variantId": "var_nope", "availableQuantity": 1}]})
        self.assertEqual(missing.json()["error"]["code"], "VARIANT_NOT_FOUND")
        audit = core.DomainAudit.objects.filter(action="storefront.inventory.adjusted").latest("id")
        self.assertEqual(audit.evidence["after"], 42)

    def test_categories(self):
        created = self.admin.sf_post("/admin/categories", {"name": "Zines", "slug": "zines", "description": ""})
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(self.admin.sf_post("/admin/categories", {"name": "Zines", "slug": "zines"}).json()["error"]["code"], "SLUG_TAKEN")
        full = self.admin.sf_delete("/admin/categories/cat_ceramics")
        self.assertEqual(full.json()["error"]["code"], "CATEGORY_NOT_EMPTY")
        renamed = self.admin.sf_patch("/admin/categories/cat_ceramics", {"name": "Pottery", "slug": "ceramics"})
        self.assertEqual(renamed.status_code, 200, renamed.content)
        self.assertTrue(core.Product.objects.filter(business=self.business, category="Pottery").exists())
        self.assertEqual(self.admin.sf_delete(f"/admin/categories/{created.json()['id']}").status_code, 204)
        ids = [c["id"] for c in self.admin.sf_get("/admin/categories").json()["items"]]
        reordered = self.admin.sf_post("/admin/categories/reorder", {"ids": list(reversed(ids))}).json()["items"]
        self.assertEqual([c["id"] for c in reordered], list(reversed(ids)))


class OrderTests(BackofficeTestCase):
    def patch_order(self, number, **changes):
        current = self.admin.sf_get(f"/admin/orders/{number}").json()
        return self.admin.sf_patch(f"/admin/orders/{number}", {**changes, "expectedUpdatedAt": current["updatedAt"]})

    def test_status_flow_uses_bizora_state_machine(self):
        number = self.place_order()
        self.assertEqual(self.admin.sf_get("/admin/orders").json()["items"][0]["number"], number)
        for status in ("processing", "shipped", "delivered"):
            response = self.patch_order(number, status=status)
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(response.json()["status"], status)
        order = StorefrontOrder.objects.get(number=number).order
        order.refresh_from_db()
        self.assertEqual(order.status, "DELIVERED")
        sources = set(core.OrderStatusHistory.objects.filter(order=order).values_list("source", flat=True))
        self.assertIn("STOREFRONT_ADMIN", sources)
        history = self.admin.sf_get(f"/admin/orders/{number}").json()["history"]
        self.assertEqual([h["type"] for h in history], ["placed", "status", "status", "status"])
        self.assertEqual(history[-1]["by"], "Rahim Uddin")
        self.assertEqual(StorefrontClient().sf_get(f"/orders/{number}").status_code in (401, 403, 404), True)

    def test_invalid_transition_and_stale_write(self):
        number = self.place_order()
        jump = self.patch_order(number, status="delivered")
        self.assertEqual((jump.status_code, jump.json()["error"]["code"]), (409, "INVALID_TRANSITION"))
        stale = self.admin.sf_patch(f"/admin/orders/{number}", {"status": "processing", "expectedUpdatedAt": "2020-01-01T00:00:00Z"})
        self.assertEqual(stale.json()["error"]["code"], "STALE_WRITE")

    def test_payment_paid_then_refunded(self):
        number = self.place_order()
        self.assertEqual(self.patch_order(number, paymentStatus="paid").json()["paymentStatus"], "paid")
        order = StorefrontOrder.objects.get(number=number).order
        payment = core.Payment.objects.get(order=order)
        self.assertEqual(payment.status, "PAID")
        self.assertIsNotNone(payment.paid_at)
        self.assertEqual(self.patch_order(number, paymentStatus="refunded").json()["paymentStatus"], "refunded")
        self.assertTrue(core.Refund.objects.filter(payment=payment, status="COMPLETED").exists())

    def test_cancel_restocks_canonical_variants(self):
        before = self.canonical_stock()
        number = self.place_order()
        self.assertEqual(self.canonical_stock(), before - 2)
        response = self.patch_order(number, status="cancelled", staffNote="Customer called")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["staffNote"], "Customer called")
        self.assertEqual(self.canonical_stock(), before)
        self.assertEqual(
            [h["type"] for h in response.json()["history"]], ["placed", "status", "note"]
        )

    def test_customers_and_dashboard(self):
        shopper = StorefrontClient("karughor")
        shopper.sf_post("/auth/register", {"firstName": "Buyer", "lastName": "One", "email": "buyer@example.com", "password": "secret-pass-1"})
        self.place_order()
        customers = self.admin.sf_get("/admin/customers").json()
        self.assertEqual(customers["totalItems"], 1)
        detail = self.admin.sf_get(f"/admin/customers/{customers['items'][0]['id']}").json()
        self.assertEqual(detail["orderCount"], 1)
        dashboard = self.admin.sf_get("/admin/dashboard?range=7d").json()
        self.assertEqual((dashboard["range"], len(dashboard["series"]), dashboard["orderCount"]), ("7d", 7, 1))
        self.assertEqual(dashboard["topProducts"][0]["slug"], "ondo-stoneware-mug")
        self.assertEqual(self.admin.sf_get("/admin/dashboard?range=2d").status_code, 400)


class MediaAndSettingsTests(BackofficeTestCase):
    def upload(self, data: bytes, name="photo.png", content_type="image/png"):
        return self.admin.post(
            self.admin.prefix + "/admin/media",
            {"file": SimpleUploadedFile(name, data, content_type=content_type), "alt": "Mug"},
            format="multipart",
        )

    def test_image_dimensions(self):
        self.assertEqual(image_dimensions(png(3, 2), "image/png"), (3, 2))

    def test_upload_serve_use_and_delete(self):
        response = self.upload(png(4, 3), name="../../evil.png")
        self.assertEqual(response.status_code, 201, response.content)
        media = response.json()
        self.assertEqual((media["width"], media["height"], media["alt"]), (4, 3, "Mug"))
        self.assertEqual(media["url"], f"/api/store/media/{media['id']}")

        served = StorefrontClient().sf_get(f"/media/{media['id']}")
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served["Content-Type"], "image/png")
        self.assertEqual(b"".join(served.streaming_content)[:8], b"\x89PNG\r\n\x1a\n")
        self.assertEqual(StorefrontClient("other").sf_get(f"/media/{media['id']}").status_code, 404)

        renamed = self.admin.sf_patch(f"/admin/media/{media['id']}", {"alt": "Sand mug"})
        self.assertEqual(renamed.json()["alt"], "Sand mug")
        self.admin.sf_post("/admin/categories", {"name": "Prints", "slug": "prints", "imageMediaId": media["id"]})
        in_use = self.admin.sf_delete(f"/admin/media/{media['id']}")
        self.assertEqual(in_use.json()["error"]["code"], "MEDIA_IN_USE")

    def test_upload_validation(self):
        self.assertEqual(self.upload(b"GIF89a....", name="x.gif", content_type="image/gif").status_code, 415)
        self.assertEqual(self.upload(b"not a png", content_type="image/png").status_code, 400)
        viewer = self.signed_in("viewer@aurelo.test", "viewer-pass-123")
        forbidden = viewer.post(
            viewer.prefix + "/admin/media",
            {"file": SimpleUploadedFile("a.png", png(1, 1), content_type="image/png")},
            format="multipart",
        )
        self.assertEqual(forbidden.status_code, 403)

    def test_settings_and_shipping_guards(self):
        current = self.admin.sf_get("/admin/settings").json()
        store = current["store"]
        response = self.admin.sf_patch(
            "/admin/settings/store",
            {"name": "Karughor Studio", "tagline": store["tagline"], "supportEmail": store["supportEmail"],
             "taxRateBps": 500, "taxLabel": "VAT", "maxQuantityPerLine": 5,
             "freeShippingThreshold": {"amount": 500000, "currency": "BDT"}, "expectedUpdatedAt": current["updatedAt"]},
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(StorefrontClient().sf_get("/store").json()["name"], "Karughor Studio")

        methods = current["shippingMethods"]
        for method in methods[1:]:
            self.admin.sf_delete(f"/admin/settings/shipping-methods/{method['id']}")
        last = methods[0]
        blocked = self.admin.sf_patch(
            f"/admin/settings/shipping-methods/{last['id']}",
            {**{k: last[k] for k in ("label", "description", "price", "freeOverThreshold", "estimatedDays")}, "isActive": False},
        )
        self.assertEqual(blocked.json()["error"]["code"], "LAST_SHIPPING_METHOD")

    def test_home_and_newsletter(self):
        home = self.admin.sf_get("/admin/content/home").json()
        self.assertTrue(home["hero"]["headline"])
        before = self.admin.sf_get("/admin/newsletter").json()["totalItems"]
        StorefrontClient().sf_post("/newsletter", {"email": "fan@example.com"})
        self.assertEqual(self.admin.sf_get("/admin/newsletter").json()["totalItems"], before + 1)
