import hashlib

from django.contrib.auth.hashers import check_password
from django.core.management import call_command
from django.test import TestCase

from storefront.models import (
    Category,
    Customer,
    HomeContent,
    Order,
    OrderLine,
    PaymentMethod,
    Product,
    ProductImage,
    ShippingMethod,
    StoreConfig,
    Variant,
)


class SeedStorefrontTests(TestCase):
    @classmethod
    def setUpTestData(cls) -> None:
        call_command("seed_storefront")

    def test_seed_counts_match_frontend_fixtures(self) -> None:
        assert StoreConfig.objects.count() == 1
        assert HomeContent.objects.count() == 1
        assert Category.objects.count() == 5
        assert Product.objects.count() == 24
        assert ProductImage.objects.count() > 24
        assert Variant.objects.count() == 60
        assert ShippingMethod.objects.count() == 2
        assert PaymentMethod.objects.count() == 3
        assert Customer.objects.count() == 1
        assert Order.objects.count() == 3
        assert OrderLine.objects.count() == 5

    def test_store_config_and_demo_customer(self) -> None:
        store = StoreConfig.objects.get()
        assert store.currency == "BDT"
        assert store.tax_rate_bps == 500
        assert store.max_quantity_per_line == 10

        customer = Customer.objects.get(public_id="cus_001")
        assert customer.email == "demo@aurelo.test"
        assert customer.username == customer.email
        assert check_password("demo-pass-123", customer.password)

    def test_seeded_orders_keep_confirmation_token_hashes(self) -> None:
        order = Order.objects.get(number="AUR-100101")
        assert order.confirmation_token_hash == hashlib.sha256(b"tok_demo_0101").hexdigest()
        assert order.lines.count() == 2

    def test_variant_stock_status_is_derived(self) -> None:
        variant = Variant.objects.get(public_id="var_ondo-stoneware-mug_sand")
        assert variant.available_quantity == 25
        assert variant.stock_status == "in_stock"

        out_of_stock = Variant.objects.filter(available_quantity=0).first()
        assert out_of_stock is not None
        assert out_of_stock.stock_status == "out_of_stock"
