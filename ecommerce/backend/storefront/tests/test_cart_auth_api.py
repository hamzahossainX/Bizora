from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from storefront.models import Cart, Customer, LoginAttempt, Variant


class CartAndAuthApiTests(TestCase):
    @classmethod
    def setUpTestData(cls) -> None:
        call_command("seed_storefront")

    def setUp(self) -> None:
        self.client = APIClient()
        self.variant = Variant.objects.get(public_id="var_ondo-stoneware-mug_sand")

    def _add(self, variant_id: str, quantity: int = 1):
        return self.client.post(
            "/v1/cart/items", {"variantId": variant_id, "quantity": quantity}, format="json"
        )

    def test_guest_cart_lifecycle(self) -> None:
        empty = self.client.get("/v1/cart").json()
        assert empty == {
            "id": None,
            "lines": [],
            "itemCount": 0,
            "subtotal": {"amount": 0, "currency": "BDT"},
            "freeShippingRemaining": {"amount": 500000, "currency": "BDT"},
            "updatedAt": None,
        }

        response = self._add(self.variant.public_id)
        assert response.status_code == 200
        assert "aur_cart" in response.cookies
        cart = response.json()
        assert cart["itemCount"] == 1
        assert cart["lines"][0]["variantId"] == self.variant.public_id
        assert cart["lines"][0]["maxQuantity"] == 10
        assert cart["subtotal"]["amount"] == 145000

        line_id = cart["lines"][0]["id"]
        updated = self.client.patch(
            f"/v1/cart/items/{line_id}", {"quantity": 2}, format="json"
        ).json()
        assert updated["lines"][0]["quantity"] == 2
        assert updated["itemCount"] == 2

        removed = self.client.delete(f"/v1/cart/items/{line_id}").json()
        assert removed["lines"] == []
        assert removed["itemCount"] == 0
        assert Cart.objects.count() == 1

    def test_cart_validation_and_stock_errors(self) -> None:
        assert self._add("var_missing", 1).json()["error"]["code"] == "VARIANT_NOT_FOUND"

        too_many = self._add(self.variant.public_id, 11)
        assert too_many.status_code == 400
        assert "quantity" in too_many.json()["error"]["fields"]

        sold_out = Variant.objects.filter(available_quantity=0).first()
        assert sold_out is not None
        response = self._add(sold_out.public_id)
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "OUT_OF_STOCK"
        assert response.json()["error"]["details"]["lines"][0]["lineId"] is None

        self._add(self.variant.public_id, 2)
        insufficient = self._add(self.variant.public_id, 9)
        assert insufficient.status_code == 409
        assert insufficient.json()["error"]["code"] == "INSUFFICIENT_STOCK"
        assert insufficient.json()["error"]["details"]["available"] == 10

        missing_line = self.client.patch(
            "/v1/cart/items/line_missing", {"quantity": 1}, format="json"
        )
        assert missing_line.status_code == 404
        assert missing_line.json()["error"]["code"] == "LINE_NOT_FOUND"

    def test_register_me_and_duplicate_email(self) -> None:
        payload = {
            "firstName": "Contract",
            "lastName": "Tester",
            "email": "buyer@example.com",
            "password": "contract-pass-123",
        }
        response = self.client.post("/v1/auth/register", payload, format="json")
        assert response.status_code == 201
        assert "aur_session" in response.cookies
        assert response.json()["customer"]["email"] == "buyer@example.com"
        assert set(response.json()["customer"]) == {
            "id",
            "email",
            "firstName",
            "lastName",
            "createdAt",
        }

        me = self.client.get("/v1/auth/me")
        assert me.status_code == 200
        assert me.json()["customer"]["email"] == "buyer@example.com"

        duplicate = self.client.post("/v1/auth/register", payload, format="json")
        assert duplicate.status_code == 409
        assert duplicate.json()["error"]["code"] == "EMAIL_TAKEN"

        invalid = self.client.post(
            "/v1/auth/register", {**payload, "password": "short"}, format="json"
        )
        assert invalid.status_code == 400
        assert "password" in invalid.json()["error"]["fields"]

    def test_guest_cart_merges_into_customer_cart(self) -> None:
        self._add(self.variant.public_id, 2)
        assert "aur_cart" in self.client.cookies

        response = self.client.post(
            "/v1/auth/register",
            {
                "firstName": "Merge",
                "lastName": "Tester",
                "email": "merge@example.com",
                "password": "contract-pass-123",
            },
            format="json",
        )
        assert response.status_code == 201
        assert response.cookies["aur_cart"].value == ""

        cart = self.client.get("/v1/cart").json()
        assert cart["id"] is not None
        assert cart["itemCount"] == 2
        assert cart["lines"][0]["variantId"] == self.variant.public_id

    def test_sign_in_rate_limit_bearer_and_sign_out(self) -> None:
        good_payload = {"email": "demo@aurelo.test", "password": "wrong-pass"}
        for _ in range(5):
            response = self.client.post("/v1/auth/sign-in", good_payload, format="json")
            assert response.status_code == 401
            assert response.json()["error"]["code"] == "INVALID_CREDENTIALS"
        assert LoginAttempt.objects.count() == 5

        limited = self.client.post("/v1/auth/sign-in", good_payload, format="json")
        assert limited.status_code == 429
        assert limited.json()["error"]["code"] == "RATE_LIMITED"
        assert limited.json()["error"]["details"] == {"retryAfterSeconds": 60}
        assert limited.headers["Retry-After"] == "60"

        LoginAttempt.objects.all().delete()
        signed_in = self.client.post(
            "/v1/auth/sign-in",
            {"email": "demo@aurelo.test", "password": "demo-pass-123"},
            format="json",
        )
        assert signed_in.status_code == 200
        token = signed_in.cookies["aur_session"].value
        assert Customer.objects.get(public_id="cus_001").email == "demo@aurelo.test"

        bearer_client = APIClient()
        me = bearer_client.get("/v1/auth/me", HTTP_AUTHORIZATION=f"Bearer {token}")
        assert me.status_code == 200
        assert me.json()["customer"]["email"] == "demo@aurelo.test"

        sign_out = self.client.post("/v1/auth/sign-out")
        assert sign_out.status_code == 204
        assert self.client.get("/v1/auth/me").status_code == 401
        assert bearer_client.get("/v1/auth/me", HTTP_AUTHORIZATION=f"Bearer {token}").status_code == 401
