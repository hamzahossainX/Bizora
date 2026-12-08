"""Storefront channel models.

Canonical business facts (products, variants, stock, customers, orders, payments) live in the
core ``app`` models. The tables here hold only what the storefront channel needs on top of them:
store configuration, presentation fields, customer logins, carts and checkout bookkeeping.

All storefront rows are scoped to one ``app.Business``. Monetary values that exist only in the
channel (shipping prices, thresholds, compare-at prices) are integer minor units, matching the
``/v1`` contract; canonical prices stay ``Decimal`` major units on the core models.
"""

from __future__ import annotations

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

LOW_STOCK_THRESHOLD = 5


class StorefrontSettings(models.Model):
    """Per-business storefront configuration; one row enables the channel for a business."""

    business = models.OneToOneField(
        "app.Business", on_delete=models.CASCADE, related_name="storefront_settings"
    )
    connection = models.ForeignKey(
        "app.IntegrationConnection", on_delete=models.PROTECT, related_name="+"
    )
    enabled = models.BooleanField(default=True)
    name = models.CharField(max_length=120)
    tagline = models.CharField(max_length=255, blank=True)
    locale = models.CharField(max_length=35, default="en-BD")
    support_email = models.EmailField(max_length=254)
    tax_rate_bps = models.PositiveIntegerField(
        default=0, validators=[MinValueValidator(0), MaxValueValidator(10000)]
    )
    tax_label = models.CharField(max_length=60, default="VAT")
    max_quantity_per_line = models.PositiveIntegerField(default=10)
    free_shipping_threshold_amount = models.BigIntegerField(null=True, blank=True)
    order_number_prefix = models.CharField(max_length=10, default="KAR")
    next_order_sequence = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_settings"
        verbose_name_plural = "storefront settings"

    def __str__(self) -> str:
        return self.name

    @property
    def currency(self) -> str:
        return self.business.currency


class ShippingMethod(models.Model):
    store = models.ForeignKey(
        StorefrontSettings, on_delete=models.CASCADE, related_name="shipping_methods"
    )
    external_id = models.CharField(max_length=64)
    label = models.CharField(max_length=120)
    description = models.CharField(max_length=255, blank=True)
    price_amount = models.BigIntegerField(default=0)
    free_over_threshold = models.BooleanField(default=False)
    estimated_min_days = models.PositiveIntegerField()
    estimated_max_days = models.PositiveIntegerField()
    position = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "storefront_shipping_method"
        ordering = ["position", "id"]
        constraints = [
            models.UniqueConstraint(fields=["store", "external_id"], name="sfc_shipping_store_id_uniq"),
            models.CheckConstraint(check=models.Q(price_amount__gte=0), name="sfc_shipping_price_gte_zero"),
        ]

    def __str__(self) -> str:
        return self.label


class PaymentMethod(models.Model):
    store = models.ForeignKey(
        StorefrontSettings, on_delete=models.CASCADE, related_name="payment_methods"
    )
    external_id = models.CharField(max_length=64)
    label = models.CharField(max_length=120)
    description = models.CharField(max_length=500, blank=True)
    enabled = models.BooleanField(default=False)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "storefront_payment_method"
        ordering = ["position", "id"]
        constraints = [
            models.UniqueConstraint(fields=["store", "external_id"], name="sfc_payment_store_id_uniq"),
        ]

    def __str__(self) -> str:
        return self.label


class Country(models.Model):
    store = models.ForeignKey(StorefrontSettings, on_delete=models.CASCADE, related_name="countries")
    code = models.CharField(max_length=3)
    name = models.CharField(max_length=120)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "storefront_country"
        ordering = ["position", "id"]
        verbose_name_plural = "countries"
        constraints = [
            models.UniqueConstraint(fields=["store", "code"], name="sfc_country_store_code_uniq"),
        ]

    def __str__(self) -> str:
        return self.name


class HomeContent(models.Model):
    business = models.OneToOneField(
        "app.Business", on_delete=models.CASCADE, related_name="storefront_home"
    )
    content = models.JSONField()
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_home_content"


class NewsletterSubscriber(models.Model):
    business = models.ForeignKey("app.Business", on_delete=models.CASCADE, related_name="+")
    email = models.EmailField(max_length=254)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "storefront_newsletter_subscriber"
        constraints = [
            models.UniqueConstraint(fields=["business", "email"], name="sfc_newsletter_business_email_uniq"),
        ]
