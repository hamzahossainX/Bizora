"""Request validation for back office write endpoints."""

from __future__ import annotations

from rest_framework import serializers

from storefront.backoffice.constants import BADGES, ORDER_STATUS_TRANSITIONS, PAYMENT_STATUS_TRANSITIONS

SLUG_REGEX = r"^[a-z0-9]+(?:-[a-z0-9]+)*$"
HEX_COLOR_REGEX = r"^#[0-9A-Fa-f]{6}$"
CURRENCY_REGEX = r"^[A-Z]{3}$"


class CategoryInputSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    slug = serializers.RegexField(SLUG_REGEX, max_length=100)
    description = serializers.CharField(max_length=500, required=False, default="", allow_blank=True)
    imageMediaId = serializers.CharField(allow_null=True, required=False, default=None)
    expectedUpdatedAt = serializers.CharField(required=False, allow_null=True)


class MoneyInputSerializer(serializers.Serializer):
    amount = serializers.IntegerField(min_value=0)
    currency = serializers.RegexField(CURRENCY_REGEX)


class DetailInputSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=60)
    value = serializers.CharField(max_length=200)


class OptionValueInputSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=30)
    swatch = serializers.RegexField(HEX_COLOR_REGEX, allow_null=True, required=False)


class OptionInputSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=30)
    values = serializers.ListField(child=OptionValueInputSerializer(), min_length=1, max_length=20)


class VariantInputSerializer(serializers.Serializer):
    id = serializers.CharField(allow_null=True, required=False)
    sku = serializers.CharField(max_length=80)
    options = serializers.DictField(child=serializers.CharField(), required=False, default=dict)
    price = MoneyInputSerializer()
    compareAtPrice = MoneyInputSerializer(allow_null=True, required=False)
    availableQuantity = serializers.IntegerField(min_value=0, max_value=100000)


class ProductImageInputSerializer(serializers.Serializer):
    mediaId = serializers.CharField()
    alt = serializers.CharField(max_length=500, allow_blank=True, required=False, default="")


class ProductInputSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    slug = serializers.RegexField(SLUG_REGEX, max_length=140)
    subtitle = serializers.CharField(max_length=255, allow_blank=True, required=False, default="")
    categoryId = serializers.CharField()
    description = serializers.ListField(
        child=serializers.CharField(max_length=2000), max_length=10, required=False, default=list
    )
    details = serializers.ListField(
        child=DetailInputSerializer(), max_length=20, required=False, default=list
    )
    badges = serializers.ListField(
        child=serializers.ChoiceField(choices=BADGES), required=False, default=list
    )
    isActive = serializers.BooleanField()
    options = serializers.ListField(
        child=OptionInputSerializer(), required=False, default=list
    )
    variants = serializers.ListField(child=VariantInputSerializer(), min_length=1)
    images = serializers.ListField(
        child=ProductImageInputSerializer(), max_length=12, required=False, default=list
    )
    expectedUpdatedAt = serializers.CharField(required=False, allow_null=True)

    def validate(self, attrs: dict) -> dict:
        options = attrs.get("options", [])
        variants = attrs.get("variants", [])
        if len(options) > 3:
            raise serializers.ValidationError({"options": ["At most 3 options allowed."]})

        seen_option_names: set[str] = set()
        for option in options:
            name_key = option["name"].lower()
            if name_key in seen_option_names:
                raise serializers.ValidationError(
                    {"options": ["Option names must be unique."]}
                )
            seen_option_names.add(name_key)

        seen_skus: set[str] = set()
        seen_combinations: set[str] = set()
        for index, variant in enumerate(variants):
            sku_key = variant["sku"].lower()
            if sku_key in seen_skus:
                raise serializers.ValidationError(
                    {"variants": [f"Duplicate SKU at variant {index + 1}."]}
                )
            seen_skus.add(sku_key)

            compare_at = variant.get("compareAtPrice")
            price = variant["price"]
            if compare_at:
                if compare_at["currency"] != price["currency"] or compare_at["amount"] <= price["amount"]:
                    raise serializers.ValidationError(
                        {"variants": ["Compare at price must be greater than price."]}
                    )

            variant_options = variant.get("options") or {}
            if not options:
                if variant_options:
                    raise serializers.ValidationError(
                        {"variants": ["Variant options must be empty when no options are defined."]}
                    )
            else:
                for option in options:
                    value = variant_options.get(option["name"])
                    labels = {item["label"] for item in option["values"]}
                    if not value or value not in labels:
                        raise serializers.ValidationError(
                            {"variants": [f"Invalid value for option \"{option['name']}\"."]}
                        )
                if set(variant_options) != {option["name"] for option in options}:
                    raise serializers.ValidationError(
                        {"variants": ["Variant has unknown option keys."]}
                    )

            combo = "|".join(
                f"{option['name']}:{variant_options.get(option['name'], '')}" for option in options
            )
            if combo in seen_combinations:
                raise serializers.ValidationError(
                    {"variants": ["Duplicate variant option combination."]}
                )
            seen_combinations.add(combo)

        return attrs


class ProductStatusSerializer(serializers.Serializer):
    isActive = serializers.BooleanField()
    expectedUpdatedAt = serializers.CharField(required=False, allow_null=True)


class CategoryReorderSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.CharField(), min_length=1)


class InventoryAdjustItemSerializer(serializers.Serializer):
    variantId = serializers.CharField()
    availableQuantity = serializers.IntegerField(min_value=0, max_value=100000)


class InventoryAdjustSerializer(serializers.Serializer):
    changes = serializers.ListField(
        child=InventoryAdjustItemSerializer(), min_length=1, max_length=200
    )


class OrderUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=list(ORDER_STATUS_TRANSITIONS), required=False)
    paymentStatus = serializers.ChoiceField(
        choices=list(PAYMENT_STATUS_TRANSITIONS), required=False
    )
    staffNote = serializers.CharField(max_length=1000, allow_null=True, required=False)
    expectedUpdatedAt = serializers.CharField()


class CtaInputSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=60)
    href = serializers.RegexField(r"^/")


class HomeSectionInputSerializer(serializers.Serializer):
    eyebrow = serializers.CharField(max_length=120, allow_blank=True)
    headline = serializers.CharField(max_length=200)
    imageMediaId = serializers.CharField()
    imageAlt = serializers.CharField(max_length=500, allow_blank=True)


class HeroInputSerializer(HomeSectionInputSerializer):
    subheadline = serializers.CharField(max_length=300, allow_blank=True)
    cta = CtaInputSerializer()


class EditorialInputSerializer(HomeSectionInputSerializer):
    body = serializers.ListField(
        child=serializers.CharField(max_length=2000), min_length=1, max_length=4
    )
    cta = CtaInputSerializer()


class ValueInputSerializer(serializers.Serializer):
    icon = serializers.ChoiceField(choices=["truck", "leaf", "refresh", "shield"])
    title = serializers.CharField(max_length=100)
    body = serializers.CharField(max_length=300)


class HomeContentInputSerializer(serializers.Serializer):
    hero = HeroInputSerializer()
    featuredCategorySlugs = serializers.ListField(
        child=serializers.RegexField(SLUG_REGEX), min_length=1, max_length=4
    )
    editorial = EditorialInputSerializer()
    values = serializers.ListField(child=ValueInputSerializer(), min_length=4, max_length=4)
    expectedUpdatedAt = serializers.CharField()


class StoreSettingsInputSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    tagline = serializers.CharField(max_length=255, allow_blank=True)
    supportEmail = serializers.EmailField()
    taxRateBps = serializers.IntegerField(min_value=0, max_value=10000)
    taxLabel = serializers.CharField(max_length=60)
    maxQuantityPerLine = serializers.IntegerField(min_value=1, max_value=100)
    freeShippingThreshold = MoneyInputSerializer(allow_null=True)
    expectedUpdatedAt = serializers.CharField()


class EstimatedDaysInputSerializer(serializers.Serializer):
    min = serializers.IntegerField(min_value=0)
    max = serializers.IntegerField(min_value=0)

    def validate(self, attrs: dict) -> dict:
        if attrs["max"] < attrs["min"]:
            raise serializers.ValidationError({"max": ["Max days must be >= min days."]})
        return attrs


class ShippingMethodInputSerializer(serializers.Serializer):
    id = serializers.RegexField(SLUG_REGEX, max_length=100, required=False)
    label = serializers.CharField(max_length=120)
    description = serializers.CharField(max_length=255, allow_blank=True)
    price = MoneyInputSerializer()
    freeOverThreshold = serializers.BooleanField()
    estimatedDays = EstimatedDaysInputSerializer()
    isActive = serializers.BooleanField()


class CreateShippingMethodInputSerializer(ShippingMethodInputSerializer):
    id = serializers.RegexField(SLUG_REGEX, max_length=100)


class PaymentMethodInputSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()
