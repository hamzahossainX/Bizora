"""Phase 2: catalog endpoints backed by canonical Bizora products and variants."""

from __future__ import annotations

from decimal import Decimal

from django.test import TestCase

from app import models as core
from storefront.models import StorefrontProduct, StorefrontVariant
from storefront.services import demo_seed
from storefront.services.catalog_sync import upsert_product
from storefront.services.provisioning import load_fixture
from storefront.tests.helpers import StorefrontClient, make_business, reset_throttles


def seed(slug: str = "karughor"):
    business = make_business(slug)
    demo_seed.seed(business)
    return business


class CatalogApiTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.business = seed()

    def setUp(self):
        reset_throttles()
        self.client = StorefrontClient("karughor")

    def test_categories_have_live_product_counts(self):
        items = self.client.sf_get("/categories").json()["items"]
        self.assertEqual([item["slug"] for item in items], ["ceramics", "linen", "lighting", "stationery", "bags"])
        self.assertTrue(all(item["productCount"] > 0 for item in items))

    def test_product_list_pagination_and_facets(self):
        body = self.client.sf_get("/products").json()
        self.assertEqual((body["page"], body["pageSize"], body["totalItems"], body["totalPages"]), (1, 24, 24, 1))
        self.assertEqual(set(body["facets"]), {"categories", "colors", "sizes", "price"})
        self.assertEqual(len(body["facets"]["categories"]), 5)
        self.assertEqual(body["facets"]["price"]["min"]["amount"], 95000)
        first = body["items"][0]
        self.assertEqual(
            set(first),
            {"id", "slug", "name", "subtitle", "category", "price", "compareAtPrice", "images", "badges", "stockStatus", "swatches"},
        )
        self.assertLessEqual(len(first["images"]), 2)
        self.assertEqual(first["price"]["currency"], "BDT")

    def test_sort_and_invalid_query(self):
        amounts = [i["price"]["amount"] for i in self.client.sf_get("/products?sort=price-asc&pageSize=5").json()["items"]]
        self.assertEqual(amounts, sorted(amounts))
        error = self.client.sf_get("/products?pageSize=0").json()["error"]
        self.assertEqual(error["code"], "VALIDATION_FAILED")
        self.assertIn("pageSize", error["fields"])
        self.assertIn("inStock", self.client.sf_get("/products?inStock=yes").json()["error"]["fields"])

    def test_filters(self):
        body = self.client.sf_get("/products?category=ceramics").json()
        self.assertEqual(body["totalItems"], 5)
        self.assertTrue(all(item["category"]["slug"] == "ceramics" for item in body["items"]))
        sale = self.client.sf_get("/products?collection=sale").json()
        self.assertGreater(sale["totalItems"], 0)
        self.assertTrue(all(item["compareAtPrice"] is not None for item in sale["items"]))
        in_stock = self.client.sf_get("/products?inStock=true").json()
        self.assertTrue(all(item["stockStatus"] != "out_of_stock" for item in in_stock["items"]))

    def test_product_detail_related_and_not_found(self):
        detail = self.client.sf_get("/products/ondo-stoneware-mug").json()
        self.assertEqual(detail["slug"], "ondo-stoneware-mug")
        self.assertEqual(len(detail["variants"]), 3)
        self.assertEqual(detail["defaultVariantId"], "var_ondo-stoneware-mug_sand")
        self.assertTrue(detail["createdAt"].endswith("Z"))
        self.assertEqual(detail["variants"][0]["sku"], "AUR-001-SAN")
        related = self.client.sf_get("/products/ondo-stoneware-mug/related?limit=3").json()["items"]
        self.assertEqual(len(related), 3)
        self.assertNotIn("ondo-stoneware-mug", [item["slug"] for item in related])
        missing = self.client.sf_get("/products/this-slug-does-not-exist-123")
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json()["error"]["code"], "NOT_FOUND")

    def test_suggest(self):
        self.assertEqual(self.client.sf_get("/search/suggest?q=a").json(), {"query": "a", "products": [], "categories": []})
        result = self.client.sf_get("/search/suggest?q=mug").json()
        self.assertTrue(any(p["name"] == "Ondo Stoneware Mug" for p in result["products"]))

    def test_catalog_is_backed_by_canonical_records(self):
        listing = StorefrontProduct.objects.get(business=self.business, slug="ondo-stoneware-mug")
        product = listing.product
        self.assertEqual(product.business_id, self.business.id)
        self.assertEqual(product.price, Decimal("1450.00"))
        self.assertEqual(product.category, "Ceramics")
        self.assertEqual(product.inventory_quantity, 75)
        self.assertTrue(
            core.ProductExternalReference.objects.filter(
                product=product, external_product_id="prod_001", external_variant_id__isnull=True
            ).exists()
        )
        variant = StorefrontVariant.objects.get(business=self.business, public_id="var_ondo-stoneware-mug_sand")
        self.assertEqual(variant.variant.sku, "AUR-001-SAN")
        self.assertEqual(variant.variant.inventory_quantity, 25)

    def test_canonical_changes_are_visible_immediately(self):
        listing = StorefrontProduct.objects.get(business=self.business, slug="ondo-stoneware-mug")
        core.Product.objects.filter(pk=listing.product_id).update(price=Decimal("1500.50"))
        core.ProductVariant.objects.filter(storefront__product=listing).update(inventory_quantity=0)
        detail = self.client.sf_get("/products/ondo-stoneware-mug").json()
        self.assertEqual(detail["price"]["amount"], 150050)
        self.assertEqual(detail["stockStatus"], "out_of_stock")

        core.Product.objects.filter(pk=listing.product_id).update(status="ARCHIVED")
        self.assertEqual(self.client.sf_get("/products/ondo-stoneware-mug").status_code, 404)
        self.assertEqual(self.client.sf_get("/products").json()["totalItems"], 23)

    def test_unpublished_products_are_hidden(self):
        StorefrontProduct.objects.filter(business=self.business, slug="ondo-stoneware-mug").update(is_published=False)
        self.assertEqual(self.client.sf_get("/products/ondo-stoneware-mug").status_code, 404)


class CatalogIsolationAndIdempotencyTests(TestCase):
    def setUp(self):
        reset_throttles()

    def test_two_businesses_have_independent_catalogs(self):
        seed("store-a")
        business_b = seed("store-b")
        StorefrontProduct.objects.filter(business=business_b, slug="ondo-stoneware-mug").update(is_published=False)
        self.assertEqual(StorefrontClient("store-a").sf_get("/products").json()["totalItems"], 24)
        self.assertEqual(StorefrontClient("store-b").sf_get("/products").json()["totalItems"], 23)

    def test_reseeding_does_not_duplicate(self):
        business = seed("karughor")
        demo_seed.seed(business)
        self.assertEqual(core.Product.objects.filter(business=business).count(), 24)
        self.assertEqual(core.ProductVariant.objects.filter(product__business=business).count(), 60)
        self.assertEqual(StorefrontVariant.objects.filter(business=business).count(), 60)

    def test_reuses_products_created_by_legacy_webhook(self):
        """A product synced earlier by the signed webhook becomes the listing's canonical product."""
        from app.integrations.storefront.sync import _handle_product_upserted
        from django.utils import timezone

        business = make_business("karughor")
        store = demo_seed.enable_storefront(business)
        fixture = load_fixture("products.json")["items"][0]
        webhook_product, _ = _handle_product_upserted(
            business,
            store.connection,
            {
                "externalId": fixture["id"],
                "name": fixture["name"],
                "priceAmount": fixture["price"]["amount"],
                "variants": [
                    {"externalId": v["id"], "sku": v["sku"], "title": v["title"], "priceAmount": v["price"]["amount"], "availableQuantity": 3}
                    for v in fixture["variants"]
                ],
            },
            occurred_at=timezone.now(),
        )
        listing = upsert_product(store, fixture)
        self.assertEqual(listing.product_id, webhook_product.id)
        self.assertEqual(core.Product.objects.filter(business=business).count(), 1)
        self.assertEqual(core.ProductVariant.objects.filter(product__business=business).count(), len(fixture["variants"]))
