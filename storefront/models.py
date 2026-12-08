"""Storefront channel models.

Canonical business facts (products, variants, stock, customers, orders, payments) live in the
core ``app`` models. The tables here hold only what the storefront channel needs on top of them:
store configuration, presentation fields, customer logins, carts and checkout bookkeeping.

All storefront rows are scoped to one ``app.Business``. Monetary values that exist only in the
channel (shipping prices, thresholds, compare-at prices) are integer minor units, matching the
``/v1`` contract; canonical prices stay ``Decimal`` major units on the core models.
"""

from __future__ import annotations

from django.conf import settings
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


class Category(models.Model):
    business = models.ForeignKey("app.Business", on_delete=models.CASCADE, related_name="+")
    public_id = models.CharField(max_length=64)
    slug = models.SlugField(max_length=100)
    name = models.CharField(max_length=120)
    description = models.CharField(max_length=500, blank=True)
    image = models.JSONField(null=True, blank=True)
    position = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_category"
        ordering = ["position", "id"]
        verbose_name_plural = "categories"
        constraints = [
            models.UniqueConstraint(fields=["business", "slug"], name="sfc_category_business_slug_uniq"),
            models.UniqueConstraint(fields=["business", "public_id"], name="sfc_category_business_pid_uniq"),
        ]

    def __str__(self) -> str:
        return self.name


class StorefrontProduct(models.Model):
    """Storefront presentation of one canonical ``app.Product``.

    Name, price and lifecycle status are read from the canonical product so Bizora stays the
    single source of truth; this row adds what only the shop needs.
    """

    business = models.ForeignKey("app.Business", on_delete=models.CASCADE, related_name="+")
    product = models.OneToOneField("app.Product", on_delete=models.CASCADE, related_name="storefront")
    public_id = models.CharField(max_length=64)
    slug = models.SlugField(max_length=140)
    subtitle = models.CharField(max_length=255, blank=True)
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="products")
    compare_at_amount = models.BigIntegerField(null=True, blank=True)
    badges = models.JSONField(default=list, blank=True)
    swatches = models.JSONField(default=list, blank=True)
    description = models.JSONField(default=list, blank=True)
    details = models.JSONField(default=list, blank=True)
    options = models.JSONField(default=list, blank=True)
    default_variant_id = models.CharField(max_length=140, blank=True)
    position = models.PositiveIntegerField(default=0)
    is_published = models.BooleanField(default=True)
    listed_at = models.DateTimeField()
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_product"
        ordering = ["position", "id"]
        constraints = [
            models.UniqueConstraint(fields=["business", "slug"], name="sfc_product_business_slug_uniq"),
            models.UniqueConstraint(fields=["business", "public_id"], name="sfc_product_business_pid_uniq"),
        ]
        indexes = [models.Index(fields=["business", "is_published", "position"], name="sfc_product_listing_idx")]

    def __str__(self) -> str:
        return self.slug

    @property
    def name(self) -> str:
        return self.product.name

    @property
    def price_amount(self) -> int:
        from storefront.money import to_minor

        return to_minor(self.product.price)

    @property
    def is_active(self) -> bool:
        return self.is_published and self.product.status == "ACTIVE"


class StorefrontProductImage(models.Model):
    product = models.ForeignKey(StorefrontProduct, on_delete=models.CASCADE, related_name="images")
    media_id = models.CharField(max_length=64, blank=True)
    url = models.CharField(max_length=500)
    alt = models.CharField(max_length=500, blank=True)
    width = models.PositiveIntegerField()
    height = models.PositiveIntegerField()
    position = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "storefront_product_image"
        ordering = ["position", "id"]


class StorefrontVariant(models.Model):
    """Storefront presentation of one canonical ``app.ProductVariant``.

    SKU, price and stock are canonical (``app.ProductVariant``); checkout locks and decrements
    the canonical row.
    """

    business = models.ForeignKey("app.Business", on_delete=models.CASCADE, related_name="+")
    product = models.ForeignKey(StorefrontProduct, on_delete=models.CASCADE, related_name="variants")
    variant = models.OneToOneField("app.ProductVariant", on_delete=models.CASCADE, related_name="storefront")
    public_id = models.CharField(max_length=140)
    title = models.CharField(max_length=160)
    options = models.JSONField(default=dict, blank=True)
    compare_at_amount = models.BigIntegerField(null=True, blank=True)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "storefront_variant"
        ordering = ["position", "id"]
        constraints = [
            models.UniqueConstraint(fields=["business", "public_id"], name="sfc_variant_business_pid_uniq"),
        ]

    def __str__(self) -> str:
        return self.public_id

    @property
    def sku(self) -> str:
        return self.variant.sku or self.public_id

    @property
    def price_amount(self) -> int:
        from storefront.money import to_minor

        price = self.variant.price if self.variant.price is not None else self.product.product.price
        return to_minor(price)

    @property
    def available_quantity(self) -> int:
        if self.variant.status != "ACTIVE":
            return 0
        return max(0, self.variant.inventory_quantity or 0)

    @property
    def stock_status(self) -> str:
        available = self.available_quantity
        if available == 0:
            return "out_of_stock"
        if available <= LOW_STOCK_THRESHOLD:
            return "low_stock"
        return "in_stock"


class CustomerAccount(models.Model):
    """Storefront login for a canonical ``app.Customer`` (one account per email per business)."""

    business = models.ForeignKey("app.Business", on_delete=models.CASCADE, related_name="+")
    customer = models.ForeignKey("app.Customer", on_delete=models.PROTECT, related_name="storefront_accounts")
    public_id = models.CharField(max_length=64)
    email = models.EmailField(max_length=254)
    first_name = models.CharField(max_length=60)
    last_name = models.CharField(max_length=60)
    password = models.CharField(max_length=255)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField()

    class Meta:
        db_table = "storefront_customer_account"
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["business", "email"], name="sfc_account_business_email_uniq"),
            models.UniqueConstraint(fields=["business", "public_id"], name="sfc_account_business_pid_uniq"),
        ]

    def __str__(self) -> str:
        return self.email


class CustomerSession(models.Model):
    account = models.ForeignKey(CustomerAccount, on_delete=models.CASCADE, related_name="sessions")
    jti = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "storefront_customer_session"
        indexes = [models.Index(fields=["account", "expires_at"], name="sfc_session_account_exp_idx")]


class LoginAttempt(models.Model):
    SCOPE_CUSTOMER = "customer"
    SCOPE_ADMIN = "admin"

    business = models.ForeignKey("app.Business", on_delete=models.CASCADE, related_name="+")
    scope = models.CharField(max_length=20, default=SCOPE_CUSTOMER)
    email = models.EmailField(max_length=254)
    successful = models.BooleanField(default=False)
    occurred_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "storefront_login_attempt"
        indexes = [models.Index(fields=["business", "email", "occurred_at"], name="sfc_login_email_time_idx")]


class Cart(models.Model):
    business = models.ForeignKey("app.Business", on_delete=models.CASCADE, related_name="+")
    public_id = models.CharField(max_length=64, unique=True)
    account = models.OneToOneField(
        CustomerAccount, on_delete=models.CASCADE, related_name="cart", null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_cart"


class CartLine(models.Model):
    cart = models.ForeignKey(Cart, on_delete=models.CASCADE, related_name="lines")
    public_id = models.CharField(max_length=64, unique=True)
    variant = models.ForeignKey(StorefrontVariant, on_delete=models.CASCADE, related_name="cart_lines")
    quantity = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_cart_line"
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["cart", "variant"], name="sfc_cartline_cart_variant_uniq"),
            models.CheckConstraint(check=models.Q(quantity__gt=0), name="sfc_cartline_quantity_gt_zero"),
        ]


class StorefrontOrder(models.Model):
    """Storefront view of one canonical ``app.Order`` placed through this channel.

    Totals, status, items and payment are canonical; this row keeps the public number, the
    confirmation token hash and the checkout snapshot the contract returns.
    """

    business = models.ForeignKey("app.Business", on_delete=models.CASCADE, related_name="+")
    order = models.OneToOneField("app.Order", on_delete=models.PROTECT, related_name="storefront")
    account = models.ForeignKey(
        CustomerAccount, on_delete=models.SET_NULL, related_name="orders", null=True, blank=True
    )
    public_id = models.CharField(max_length=64)
    number = models.CharField(max_length=40)
    confirmation_token_hash = models.CharField(max_length=64)
    email = models.EmailField(max_length=254)
    phone = models.CharField(max_length=30)
    shipping_address = models.JSONField()
    shipping_method_id = models.CharField(max_length=64)
    shipping_method_label = models.CharField(max_length=120)
    shipping_method_price_amount = models.BigIntegerField(default=0)
    payment_method_id = models.CharField(max_length=64)
    payment_method_label = models.CharField(max_length=120)
    note = models.CharField(max_length=500, null=True, blank=True)
    staff_note = models.CharField(max_length=1000, null=True, blank=True)
    placed_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_order"
        ordering = ["-placed_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["business", "number"], name="sfc_order_business_number_uniq"),
            models.UniqueConstraint(fields=["business", "public_id"], name="sfc_order_business_pid_uniq"),
        ]
        indexes = [models.Index(fields=["account", "placed_at"], name="sfc_order_account_placed_idx")]

    def __str__(self) -> str:
        return self.number


class CheckoutIdempotency(models.Model):
    business = models.ForeignKey("app.Business", on_delete=models.CASCADE, related_name="+")
    key = models.CharField(max_length=200)
    request_hash = models.CharField(max_length=64)
    response_body = models.JSONField()
    status = models.PositiveSmallIntegerField(default=201)
    order = models.ForeignKey(StorefrontOrder, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()

    class Meta:
        db_table = "storefront_checkout_idempotency"
        constraints = [
            models.UniqueConstraint(fields=["business", "key"], name="sfc_idempotency_business_key_uniq"),
        ]
        indexes = [models.Index(fields=["expires_at"], name="sfc_idempotency_expiry_idx")]


# -- back office -----------------------------------------------------------------------------------


class AdminSession(models.Model):
    """Back office session of a Bizora user for one business (token stored as a SHA-256 hash).

    Access is re-checked against ``app.BusinessMembership`` on every request, so removing or
    downgrading a membership takes effect immediately.
    """

    business = models.ForeignKey("app.Business", on_delete=models.CASCADE, related_name="+")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    token_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "storefront_admin_session"
        indexes = [models.Index(fields=["user", "expires_at"], name="sfc_admin_session_user_idx")]


def _media_upload_to(instance: "StorefrontMedia", filename: str) -> str:
    from django.utils import timezone

    now = timezone.now()
    return f"storefront/{instance.business_id}/{now:%Y/%m}/{filename}"


class StorefrontMedia(models.Model):
    """Image in a store's media library (uploaded bytes, or an imported external URL)."""

    business = models.ForeignKey("app.Business", on_delete=models.CASCADE, related_name="+")
    public_id = models.CharField(max_length=64)
    file = models.FileField(upload_to=_media_upload_to, blank=True, null=True, max_length=300)
    url = models.CharField(max_length=500, blank=True)
    alt = models.CharField(max_length=500, blank=True)
    width = models.PositiveIntegerField(default=1)
    height = models.PositiveIntegerField(default=1)
    content_type = models.CharField(max_length=100, blank=True)
    size_bytes = models.BigIntegerField(default=0)
    filename = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "storefront_media"
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["business", "public_id"], name="sfc_media_business_pid_uniq"),
        ]

    def __str__(self) -> str:
        return self.public_id


class StorefrontOrderEvent(models.Model):
    """Back office activity on a storefront order (status, payment and note changes, with actor)."""

    TYPE_STATUS = "status"
    TYPE_PAYMENT = "payment"
    TYPE_NOTE = "note"

    order = models.ForeignKey(StorefrontOrder, on_delete=models.CASCADE, related_name="events")
    occurred_at = models.DateTimeField()
    event_type = models.CharField(max_length=20)
    from_status = models.CharField(max_length=20, null=True, blank=True)
    to_status = models.CharField(max_length=20, null=True, blank=True)
    actor = models.CharField(max_length=254, null=True, blank=True)
    actor_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    note = models.TextField(null=True, blank=True)

    class Meta:
        db_table = "storefront_order_event"
        ordering = ["occurred_at", "id"]
