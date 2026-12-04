from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient


class PublicCatalogApiTests(TestCase):
    @classmethod
    def setUpTestData(cls) -> None:
        call_command("seed_storefront")

    def setUp(self) -> None:
        self.client = APIClient()

    def test_store_and_home_payloads(self) -> None:
        store = self.client.get("/v1/store").json()
        assert set(store) == {
            "name",
            "tagline",
            "currency",
            "locale",
            "supportEmail",
            "taxRateBps",
            "taxLabel",
            "maxQuantityPerLine",
            "freeShippingThreshold",
            "shippingMethods",
            "paymentMethods",
            "countries",
        }
        assert store["name"] == "Karughor"
        assert store["currency"] == "BDT"
        assert [method["id"] for method in store["shippingMethods"]] == ["standard", "express"]
        assert [method["id"] for method in store["paymentMethods"]] == ["cod", "bkash", "card"]

        home = self.client.get("/v1/content/home").json()
        assert home["hero"]["headline"] == "Crafted in Bengal. Built to keep."
        assert home["featuredCategorySlugs"] == ["ceramics", "linen", "lighting", "bags"]

    def test_categories_have_live_product_counts(self) -> None:
        response = self.client.get("/v1/categories")
        assert response.status_code == 200
        items = response.json()["items"]
        assert [item["slug"] for item in items] == [
            "ceramics",
            "linen",
            "lighting",
            "stationery",
            "bags",
        ]
        assert all(item["productCount"] > 0 for item in items)

    def test_product_list_pagination_and_facets(self) -> None:
        body = self.client.get("/v1/products").json()
        assert body["page"] == 1
        assert body["pageSize"] == 24
        assert body["totalItems"] == 24
        assert body["totalPages"] == 1
        assert len(body["items"]) == 24
        assert set(body["facets"]) == {"categories", "colors", "sizes", "price"}
        assert len(body["facets"]["categories"]) == 5
        assert body["facets"]["price"]["min"]["amount"] == 95000

        first = body["items"][0]
        assert set(first) == {
            "id",
            "slug",
            "name",
            "subtitle",
            "category",
            "price",
            "compareAtPrice",
            "images",
            "badges",
            "stockStatus",
            "swatches",
        }
        assert len(first["images"]) <= 2
        assert first["price"]["currency"] == "BDT"

    def test_sort_and_invalid_query(self) -> None:
        ascending = self.client.get("/v1/products?sort=price-asc&pageSize=5").json()["items"]
        amounts = [item["price"]["amount"] for item in ascending]
        assert amounts == sorted(amounts)

        response = self.client.get("/v1/products?pageSize=0")
        assert response.status_code == 400
        error = response.json()["error"]
        assert error["code"] == "VALIDATION_FAILED"
        assert "pageSize" in error["fields"]

        response = self.client.get("/v1/products?inStock=yes")
        assert response.status_code == 400
        assert "inStock" in response.json()["error"]["fields"]

    def test_filters_and_facets_ignore_own_filter(self) -> None:
        body = self.client.get("/v1/products?category=ceramics").json()
        assert body["totalItems"] == 5
        assert all(item["category"]["slug"] == "ceramics" for item in body["items"])
        assert "ceramics" in [item["slug"] for item in body["facets"]["categories"]]

        sale = self.client.get("/v1/products?collection=sale").json()
        assert sale["totalItems"] > 0
        assert all(item["compareAtPrice"] is not None for item in sale["items"])

        in_stock = self.client.get("/v1/products?inStock=true").json()
        assert all(item["stockStatus"] != "out_of_stock" for item in in_stock["items"])

    def test_product_detail_related_and_not_found(self) -> None:
        detail = self.client.get("/v1/products/ondo-stoneware-mug").json()
        assert detail["slug"] == "ondo-stoneware-mug"
        assert len(detail["variants"]) == 3
        assert detail["defaultVariantId"] == "var_ondo-stoneware-mug_sand"
        assert set(detail) >= {
            "description",
            "details",
            "options",
            "variants",
            "defaultVariantId",
            "createdAt",
        }
        assert detail["createdAt"].endswith("Z")

        related = self.client.get("/v1/products/ondo-stoneware-mug/related?limit=3").json()
        assert len(related["items"]) == 3
        assert "ondo-stoneware-mug" not in [item["slug"] for item in related["items"]]

        response = self.client.get("/v1/products/this-slug-does-not-exist-123")
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "NOT_FOUND"

    def test_suggest_and_newsletter(self) -> None:
        short = self.client.get("/v1/search/suggest?q=a").json()
        assert short == {"query": "a", "products": [], "categories": []}

        result = self.client.get("/v1/search/suggest?q=mug").json()
        assert any(product["name"] == "Ondo Stoneware Mug" for product in result["products"])

        response = self.client.post("/v1/newsletter", {"email": "Shopper@Example.com"}, format="json")
        assert response.status_code == 202
        assert response.json() == {"status": "subscribed"}
        assert self.client.post(
            "/v1/newsletter", {"email": "shopper@example.com"}, format="json"
        ).status_code == 202

        invalid = self.client.post("/v1/newsletter", {"email": "nope"}, format="json")
        assert invalid.status_code == 400
        assert invalid.json()["error"]["code"] == "VALIDATION_FAILED"

    def test_body_endpoints_require_json(self) -> None:
        response = self.client.post("/v1/newsletter", {"email": "x@example.com"})
        assert response.status_code == 415
        assert response.json()["error"]["code"] == "UNSUPPORTED_MEDIA_TYPE"
