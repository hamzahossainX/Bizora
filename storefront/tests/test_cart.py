"""Phase 5: guest and customer carts over canonical stock."""

from __future__ import annotations

from django.conf import settings
from django.test import TestCase

from app import models as core
from storefront.models import Cart, StorefrontVariant
from storefront.services import demo_seed
from storefront.tests.helpers import StorefrontClient, make_business, reset_throttles

CART_COOKIE = settings.STOREFRONT["CART_COOKIE"]
VARIANT = "var_ondo-stoneware-mug_sand"


class CartTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.business = make_business("karughor")
        demo_seed.seed(cls.business)

    def setUp(self):
        reset_throttles()
        self.client = StorefrontClient("karughor")

    def add(self, variant_id=VARIANT, quantity=1, client=None):
        return (client or self.client).sf_post("/cart/items", {"variantId": variant_id, "quantity": quantity})

    def set_stock(self, public_id, quantity):
        core.ProductVariant.objects.filter(storefront__public_id=public_id).update(inventory_quantity=quantity)

    def test_guest_cart_lifecycle(self):
        empty = self.client.sf_get("/cart").json()
        self.assertEqual(
            empty,
            {
                "id": None,
                "lines": [],
                "itemCount": 0,
                "subtotal": {"amount": 0, "currency": "BDT"},
                "freeShippingRemaining": {"amount": 500000, "currency": "BDT"},
                "updatedAt": None,
            },
        )
        response = self.add()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertIn(CART_COOKIE, response.cookies)
        cart = response.json()
        self.assertEqual(cart["itemCount"], 1)
        line = cart["lines"][0]
        self.assertEqual(line["variantId"], VARIANT)
        self.assertEqual(line["maxQuantity"], 10)
        self.assertEqual(cart["subtotal"]["amount"], 145000)
        self.assertEqual(cart["freeShippingRemaining"]["amount"], 500000 - 145000)

        updated = self.client.sf_patch(f"/cart/items/{line['id']}", {"quantity": 2}).json()
        self.assertEqual((updated["lines"][0]["quantity"], updated["itemCount"]), (2, 2))
        removed = self.client.sf_delete(f"/cart/items/{line['id']}").json()
        self.assertEqual((removed["lines"], removed["itemCount"]), ([], 0))
        self.assertEqual(Cart.objects.count(), 1)

    def test_validation_and_stock_errors(self):
        self.assertEqual(self.add("var_missing").json()["error"]["code"], "VARIANT_NOT_FOUND")
        too_many = self.add(quantity=11)
        self.assertEqual(too_many.status_code, 400)
        self.assertIn("quantity", too_many.json()["error"]["fields"])

        self.set_stock(VARIANT, 0)
        sold_out = self.add()
        self.assertEqual(sold_out.status_code, 409)
        self.assertEqual(sold_out.json()["error"]["code"], "OUT_OF_STOCK")
        self.assertIsNone(sold_out.json()["error"]["details"]["lines"][0]["lineId"])

        self.set_stock(VARIANT, 3)
        self.assertEqual(self.add(quantity=2).status_code, 200)
        insufficient = self.add(quantity=2)
        self.assertEqual(insufficient.status_code, 409)
        self.assertEqual(insufficient.json()["error"]["code"], "INSUFFICIENT_STOCK")
        self.assertEqual(insufficient.json()["error"]["details"]["available"], 3)

        missing_line = self.client.sf_patch("/cart/items/line_missing", {"quantity": 1})
        self.assertEqual(missing_line.status_code, 404)
        self.assertEqual(missing_line.json()["error"]["code"], "LINE_NOT_FOUND")

    def test_archived_canonical_variant_cannot_be_added(self):
        core.ProductVariant.objects.filter(storefront__public_id=VARIANT).update(status="ARCHIVED")
        response = self.add()
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "OUT_OF_STOCK")

    def test_cart_cookie_from_another_business_is_ignored(self):
        other = make_business("other-shop")
        demo_seed.seed(other)
        cart_id = self.add().cookies[CART_COOKIE].value
        foreign = StorefrontClient("other-shop")
        foreign.cookies[CART_COOKIE] = cart_id
        self.assertEqual(foreign.sf_get("/cart").json()["id"], None)

    def test_guest_cart_merges_into_customer_cart_on_register(self):
        self.add(quantity=2)
        response = self.client.sf_post(
            "/auth/register",
            {"firstName": "Buyer", "lastName": "One", "email": "buyer@example.com", "password": "secret-pass-1"},
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.cookies[CART_COOKIE].value, "")
        cart = self.client.sf_get("/cart").json()
        self.assertIsNotNone(cart["id"])
        self.assertEqual(cart["itemCount"], 2)
        self.assertEqual(cart["lines"][0]["variantId"], VARIANT)

    def test_merge_into_existing_customer_cart_caps_quantity(self):
        credentials = {"email": "buyer@example.com", "password": "secret-pass-1"}
        self.client.sf_post("/auth/register", {"firstName": "B", "lastName": "O", **credentials})
        self.add(quantity=9)
        self.client.sf_post("/auth/sign-out")

        guest = StorefrontClient("karughor")
        self.add(quantity=5, client=guest)
        guest.sf_post("/auth/sign-in", credentials)
        cart = guest.sf_get("/cart").json()
        self.assertEqual(len(cart["lines"]), 1)
        self.assertEqual(cart["lines"][0]["quantity"], 10)
        self.assertEqual(Cart.objects.filter(account__isnull=True).count(), 0)
        self.assertEqual(StorefrontVariant.objects.get(public_id=VARIANT, business=self.business).variant.inventory_quantity, 25)
