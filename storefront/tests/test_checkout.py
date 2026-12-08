"""Phase 6: checkout writes canonical Bizora orders (ported from the legacy backend tests)."""

from decimal import Decimal

from django.test import TestCase

from app import models as core
from storefront.models import CheckoutIdempotency, StorefrontOrder, StorefrontVariant
from storefront.services import demo_seed
from storefront.tests.helpers import StorefrontClient, base_url, make_business, reset_throttles


class CheckoutApiTests(TestCase):
    @classmethod
    def setUpTestData(cls) -> None:
        cls.business = make_business("karughor")
        demo_seed.seed(cls.business)

    def setUp(self) -> None:
        reset_throttles()
        self.client = StorefrontClient("karughor")
        self.p = base_url("karughor")
        self.variant = StorefrontVariant.objects.select_related("variant").get(
            business=self.business, public_id="var_ondo-stoneware-mug_sand"
        )
        self.initial_order_count = StorefrontOrder.objects.count()

    def assert_canonical_order(self, sf_order, quote, quantity):
        order = sf_order.order
        assert order.business_id == self.business.id
        assert order.order_number == sf_order.number
        assert order.external_order_id == sf_order.public_id
        assert order.integration_connection_id == self.business.storefront_settings.connection_id
        assert order.status == "CONFIRMED"
        assert order.total_amount == Decimal(quote["total"]["amount"]) / 100
        assert order.customer_id == sf_order.account.customer_id
        items = list(order.orderitem_set.all())
        assert len(items) == 1
        assert items[0].product_variant_id == self.variant.variant_id
        assert items[0].quantity == quantity
        assert items[0].metadata["productSlug"] == "ondo-stoneware-mug"
        payment = order.payment_set.get()
        assert (payment.status, payment.payment_method) == ("PENDING", "COD")
        assert core.OrderStatusHistory.objects.filter(order=order, source="STOREFRONT_CHECKOUT").exists()
        assert core.CustomerTimelineEvent.objects.filter(customer=order.customer, entity_id=order.id).exists()
        product = self.variant.variant.product
        product.refresh_from_db()
        assert product.inventory_quantity == 75 - quantity

    def _add(self, variant_id: str, quantity: int = 1):
        return self.client.post(
            self.p + "/cart/items", {"variantId": variant_id, "quantity": quantity}, format="json"
        )

    def _register(self, email: str):
        return self.client.post(
            self.p + "/auth/register",
            {
                "email": email,
                "password": "contract-pass-123",
                "firstName": "Checkout",
                "lastName": "Tester",
            },
            format="json",
        )

    def _quote(self, method: str = "standard"):
        return self.client.get(self.p + f"/checkout/quote?shippingMethodId={method}")

    def _payload(self, quote: dict, **overrides):
        payload = {
            "email": "buyer@example.com",
            "phone": "+8801712345678",
            "shippingAddress": {
                "firstName": "Buyer",
                "lastName": "Tester",
                "line1": "Road 1, Block A",
                "line2": None,
                "city": "Dhaka",
                "postalCode": "1212",
                "countryCode": "BD",
            },
            "shippingMethodId": quote["shippingMethodId"],
            "paymentMethodId": "cod",
            "expectedTotal": quote["total"],
            "note": "Checkout test order",
        }
        payload.update(overrides)
        return payload

    def _place(self, payload: dict, key: str = "key-1"):
        return self.client.post(
            self.p + "/checkout", payload, format="json", HTTP_IDEMPOTENCY_KEY=key
        )

    def test_quote_math_and_free_shipping(self) -> None:
        assert self._quote().status_code == 409
        assert self._quote().json()["error"]["code"] == "CART_EMPTY"

        self._add(self.variant.public_id)
        quote = self._quote().json()
        assert quote == {
            "subtotal": {"amount": 145000, "currency": "BDT"},
            "shipping": {"amount": 8000, "currency": "BDT"},
            "tax": {"amount": 7650, "currency": "BDT"},
            "total": {"amount": 160650, "currency": "BDT"},
            "shippingMethodId": "standard",
            "freeShippingApplied": False,
            "taxRateBps": 500,
            "itemCount": 1,
        }

        express = self._quote("express").json()
        assert express["shipping"]["amount"] == 15000
        assert express["tax"]["amount"] == 8000
        assert express["total"]["amount"] == 168000
        assert express["freeShippingApplied"] is False

        cart = self.client.get(self.p + "/cart").json()
        self.client.patch(
            self.p + f"/cart/items/{cart['lines'][0]['id']}", {"quantity": 4}, format="json"
        )
        free = self._quote().json()
        assert free["subtotal"]["amount"] == 580000
        assert free["shipping"]["amount"] == 0
        assert free["tax"]["amount"] == 29000
        assert free["total"]["amount"] == 609000
        assert free["freeShippingApplied"] is True

        express_free = self._quote("express").json()
        assert express_free["shipping"]["amount"] == 15000
        assert express_free["tax"]["amount"] == 29750
        assert express_free["total"]["amount"] == 624750
        assert express_free["freeShippingApplied"] is False

    def test_quote_validation(self) -> None:
        self._add(self.variant.public_id)
        missing = self.client.get(self.p + "/checkout/quote")
        assert missing.status_code == 422
        assert missing.json()["error"]["code"] == "SHIPPING_METHOD_UNAVAILABLE"

        invalid = self.client.get(self.p + "/checkout/quote?shippingMethodId=teleport")
        assert invalid.status_code == 422
        assert invalid.json()["error"]["code"] == "SHIPPING_METHOD_UNAVAILABLE"

    def test_place_order_validation(self) -> None:
        self._add(self.variant.public_id)
        quote = self._quote().json()

        no_key = self.client.post(self.p + "/checkout", self._payload(quote), format="json")
        assert no_key.status_code == 400
        assert no_key.json()["error"]["code"] == "IDEMPOTENCY_KEY_REQUIRED"

        invalid = self._place(
            self._payload(
                quote,
                email="not-an-email",
                phone="abc",
                shippingAddress={"firstName": "", "countryCode": "BD"},
                expectedTotal={"amount": -1, "currency": "B"},
            )
        )
        assert invalid.status_code == 400
        fields = invalid.json()["error"]["fields"]
        assert "email" in fields
        assert "phone" in fields
        assert "shippingAddress.firstName" in fields
        assert "shippingAddress.line1" in fields
        assert "expectedTotal.amount" in fields
        assert "expectedTotal.currency" in fields

        country = self._place(
            self._payload(
                quote,
                shippingAddress={**self._payload(quote)["shippingAddress"], "countryCode": "ZZ"},
            ),
            key="bad-country",
        )
        assert country.status_code == 400
        assert "shippingAddress.countryCode" in country.json()["error"]["fields"]

        payment = self._place(self._payload(quote, paymentMethodId="crypto"), key="bad-payment")
        assert payment.status_code == 422
        assert payment.json()["error"]["code"] == "PAYMENT_METHOD_UNAVAILABLE"

        shipping = self._place(self._payload(quote, shippingMethodId="teleport"), key="bad-shipping")
        assert shipping.status_code == 422
        assert shipping.json()["error"]["code"] == "SHIPPING_METHOD_UNAVAILABLE"

        assert StorefrontOrder.objects.count() == self.initial_order_count
        assert CheckoutIdempotency.objects.count() == 0

    def test_price_changed_and_out_of_stock(self) -> None:
        self._add(self.variant.public_id)
        quote = self._quote().json()

        cart = self.client.get(self.p + "/cart").json()
        self.client.patch(
            self.p + f"/cart/items/{cart['lines'][0]['id']}", {"quantity": 2}, format="json"
        )
        changed = self._place(self._payload(quote), key="stale-quote")
        assert changed.status_code == 409
        assert changed.json()["error"]["code"] == "PRICE_CHANGED"
        assert changed.json()["error"]["details"]["quote"]["total"]["amount"] == 312900

        core.ProductVariant.objects.filter(pk=self.variant.variant_id).update(inventory_quantity=0)
        fresh_quote = self._quote().json()
        sold_out = self._place(self._payload(fresh_quote), key="sold-out")
        assert sold_out.status_code == 409
        assert sold_out.json()["error"]["code"] == "OUT_OF_STOCK"
        assert sold_out.json()["error"]["details"]["lines"][0]["available"] == 0
        assert StorefrontOrder.objects.count() == self.initial_order_count

    def test_idempotency_replay_and_conflict(self) -> None:
        self._add(self.variant.public_id)
        quote = self._quote().json()
        payload = self._payload(quote)

        first = self._place(payload, key="same-key")
        assert first.status_code == 201
        number = first.json()["order"]["number"]

        replay = self._place(payload, key="same-key")
        assert replay.status_code == 201
        assert replay.json()["order"]["number"] == number
        assert StorefrontOrder.objects.count() == self.initial_order_count + 1
        assert CheckoutIdempotency.objects.count() == 1

        conflict = self._place(self._payload(quote, note="Different note"), key="same-key")
        assert conflict.status_code == 409
        assert conflict.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
        assert StorefrontOrder.objects.count() == self.initial_order_count + 1

    def test_successful_checkout_side_effects(self) -> None:
        assert self._register("checkout-buyer@example.com").status_code == 201
        self._add(self.variant.public_id, 2)
        quote = self._quote().json()

        response = self._place(self._payload(quote), key="success-key")
        assert response.status_code == 201
        assert set(response.json()) == {"order", "confirmationToken"}
        assert response.cookies["aur_cart"].value == ""

        order_body = response.json()["order"]
        assert order_body["number"].startswith("KAR-")
        assert order_body["status"] == "placed"
        assert order_body["paymentStatus"] == "pending"
        assert order_body["total"] == quote["total"]
        assert order_body["shippingAddress"]["line2"] is None
        assert order_body["note"] == "Checkout test order"
        assert len(order_body["lines"]) == 1
        assert order_body["lines"][0]["quantity"] == 2

        sf_order = StorefrontOrder.objects.get(number=order_body["number"])
        assert sf_order.account.email == "checkout-buyer@example.com"
        assert self.client.get(self.p + "/cart").json()["id"] is None
        self.variant.variant.refresh_from_db()
        assert self.variant.variant.inventory_quantity == 23
        self.assert_canonical_order(sf_order, quote, quantity=2)

    def test_order_list_detail_privacy_and_confirmation_token(self) -> None:
        assert self._register("order-owner@example.com").status_code == 201
        self._add(self.variant.public_id)
        quote = self._quote().json()
        placed = self._place(self._payload(quote), key="privacy-key")
        assert placed.status_code == 201
        number = placed.json()["order"]["number"]
        token = placed.json()["confirmationToken"]

        listed = self.client.get(self.p + "/orders")
        assert listed.status_code == 200
        body = listed.json()
        assert body["page"] == 1
        assert body["pageSize"] == 10
        assert body["totalItems"] == 1
        assert body["items"][0]["number"] == number
        assert set(body["items"][0]) == {
            "number",
            "status",
            "placedAt",
            "itemCount",
            "total",
            "previewImages",
        }

        detail = self.client.get(self.p + f"/orders/{number}")
        assert detail.status_code == 200
        assert detail.json()["number"] == number

        guest = StorefrontClient("karughor")
        assert guest.get(self.p + "/orders").status_code == 401
        assert guest.get(self.p + f"/orders/{number}").status_code == 404
        assert guest.get(self.p + f"/orders/{number}?token=wrong").status_code == 404
        assert guest.get(self.p + f"/orders/{number}?token={token}").status_code == 200
        assert guest.get(self.p + "/orders/KAR-999999").status_code == 404

        invalid_page = self.client.get(self.p + "/orders?page=0")
        assert invalid_page.status_code == 400
        assert "page" in invalid_page.json()["error"]["fields"]
        invalid_size = self.client.get(self.p + "/orders?pageSize=51")
        assert invalid_size.status_code == 400
        assert "pageSize" in invalid_size.json()["error"]["fields"]

        assert self.client.post(self.p + "/auth/sign-out").status_code == 204
        assert self.client.get(self.p + "/orders").status_code == 401

    def test_guest_checkout_resolves_customer_by_email(self) -> None:
        existing = core.Customer.objects.create(business=self.business, display_name="Known buyer")
        core.CustomerContact.objects.create(
            customer=existing, contact_type="EMAIL", value="buyer@example.com", normalized_value="buyer@example.com", is_primary=True
        )
        self._add(self.variant.public_id)
        placed = self._place(self._payload(self._quote().json()), key="guest-key")
        assert placed.status_code == 201
        order = StorefrontOrder.objects.get(number=placed.json()["order"]["number"]).order
        assert order.customer_id == existing.id
        assert core.CustomerContact.objects.filter(customer=existing, contact_type="PHONE").exists()

    def test_canonical_status_changes_show_in_storefront(self) -> None:
        from app.integrations.storefront.sync import advance_order_status
        from django.utils import timezone

        self._register("status@example.com")
        self._add(self.variant.public_id)
        number = self._place(self._payload(self._quote().json()), key="status-key").json()["order"]["number"]
        order = StorefrontOrder.objects.get(number=number).order
        advance_order_status(order, "SHIPPED", changed_at=timezone.now(), note="Courier picked up")
        assert self.client.get(self.p + f"/orders/{number}").json()["status"] == "shipped"
