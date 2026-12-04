"""Database models for the Aurelo storefront.

All monetary values are stored as integer minor units. Public identifiers are
stable strings that match the storefront API contract (``prod_001``, ``var_...``,
``cart_...``, ``ord_...``).
"""

from __future__ import annotations

from django.db import models
from django.core.validators import MaxValueValidator, MinValueValidator


class SingletonModel(models.Model):
    """Base for configuration rows that only ever have one instance."""

    singleton = models.PositiveSmallIntegerField(default=1, unique=True, editable=False)

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        self.singleton = 1
        return super().save(*args, **kwargs)


class StoreConfig(SingletonModel):
    name = models.CharField(max_length=120)
    tagline = models.CharField(max_length=255, blank=True)
    currency = models.CharField(max_length=3)
    locale = models.CharField(max_length=35)
    support_email = models.EmailField(max_length=254)
    tax_rate_bps = models.PositiveIntegerField(
        default=0, validators=[MinValueValidator(0), MaxValueValidator(10000)]
    )
    tax_label = models.CharField(max_length=60)
    max_quantity_per_line = models.PositiveIntegerField(default=10)
    free_shipping_threshold_amount = models.BigIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_store_config"

    def __str__(self) -> str:
        return self.name


class ShippingMethod(models.Model):
    store = models.ForeignKey(StoreConfig, on_delete=models.CASCADE, related_name="shipping_methods")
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
        constraints = [models.UniqueConstraint(fields=["store", "external_id"], name="sf_shipping_store_id_uniq")]
        ordering = ["position", "id"]

    def __str__(self) -> str:
        return self.label


class PaymentMethod(models.Model):
    store = models.ForeignKey(StoreConfig, on_delete=models.CASCADE, related_name="payment_methods")
    external_id = models.CharField(max_length=64)
    label = models.CharField(max_length=120)
    description = models.CharField(max_length=500, blank=True)
    enabled = models.BooleanField(default=False)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "storefront_payment_method"
        constraints = [models.UniqueConstraint(fields=["store", "external_id"], name="sf_payment_store_id_uniq")]
        ordering = ["position", "id"]

    def __str__(self) -> str:
        return self.label


class Country(models.Model):
    store = models.ForeignKey(StoreConfig, on_delete=models.CASCADE, related_name="countries")
    code = models.CharField(max_length=3)
    name = models.CharField(max_length=120)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "storefront_country"
        constraints = [models.UniqueConstraint(fields=["store", "code"], name="sf_country_store_code_uniq")]
        ordering = ["position", "id"]

    def __str__(self) -> str:
        return self.name


class HomeContent(SingletonModel):
    content = models.JSONField()
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_home_content"


class Category(models.Model):
    public_id = models.CharField(max_length=64, unique=True)
    slug = models.SlugField(max_length=100, unique=True)
    name = models.CharField(max_length=120)
    description = models.CharField(max_length=500, blank=True)
    image = models.JSONField(null=True, blank=True)
    position = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_category"
        ordering = ["position", "id"]

    def __str__(self) -> str:
        return self.name


class Product(models.Model):
    public_id = models.CharField(max_length=64, unique=True)
    slug = models.SlugField(max_length=140, unique=True)
    name = models.CharField(max_length=200)
    subtitle = models.CharField(max_length=255, blank=True)
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="products")
    price_amount = models.BigIntegerField(default=0)
    compare_at_amount = models.BigIntegerField(null=True, blank=True)
    badges = models.JSONField(default=list)
    swatches = models.JSONField(default=list)
    description = models.JSONField(default=list)
    details = models.JSONField(default=list)
    options = models.JSONField(default=list)
    default_variant_id = models.CharField(max_length=120)
    created_at = models.DateTimeField()
    updated_at = models.DateTimeField(auto_now=True)
    position = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "storefront_product"
        indexes = [models.Index(fields=["is_active", "position"], name="sf_product_active_pos_idx")]
        constraints = [
            models.CheckConstraint(check=models.Q(price_amount__gte=0), name="sf_product_price_gte_zero"),
        ]
        ordering = ["position", "id"]

    def __str__(self) -> str:
        return self.name


class ProductImage(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="images")
    media_id = models.CharField(max_length=64, blank=True)
    url = models.CharField(max_length=500)
    alt = models.CharField(max_length=500, blank=True)
    width = models.PositiveIntegerField()
    height = models.PositiveIntegerField()
    position = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "storefront_product_image"
        ordering = ["position", "id"]


class Variant(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="variants")
    public_id = models.CharField(max_length=140, unique=True)
    sku = models.CharField(max_length=80, unique=True)
    title = models.CharField(max_length=160)
    options = models.JSONField(default=dict)
    price_amount = models.BigIntegerField(default=0)
    compare_at_amount = models.BigIntegerField(null=True, blank=True)
    available_quantity = models.PositiveIntegerField(default=0)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "storefront_variant"
        indexes = [models.Index(fields=["product", "position"], name="sf_variant_product_pos_idx")]
        constraints = [
            models.CheckConstraint(check=models.Q(price_amount__gte=0), name="sf_variant_price_gte_zero"),
            models.CheckConstraint(check=models.Q(available_quantity__gte=0), name="sf_variant_stock_gte_zero"),
        ]
        ordering = ["position", "id"]

    @property
    def stock_status(self) -> str:
        if self.available_quantity == 0:
            return "out_of_stock"
        if self.available_quantity <= 5:
            return "low_stock"
        return "in_stock"

    def __str__(self) -> str:
        return f"{self.product.name} — {self.title}"


class Customer(models.Model):
    public_id = models.CharField(max_length=64, unique=True)
    username = models.CharField(max_length=254, unique=True)
    email = models.EmailField(max_length=254, unique=True)
    first_name = models.CharField(max_length=60)
    last_name = models.CharField(max_length=60)
    password = models.CharField(max_length=255)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField()

    class Meta:
        db_table = "storefront_customer"
        ordering = ["id"]

    def __str__(self) -> str:
        return self.email


class CustomerSession(models.Model):
    jti = models.CharField(max_length=64, unique=True)
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="sessions")
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "storefront_customer_session"
        indexes = [models.Index(fields=["customer", "expires_at"], name="sf_session_customer_exp_idx")]


class Cart(models.Model):
    public_id = models.CharField(max_length=64, unique=True)
    customer = models.OneToOneField(
        Customer, on_delete=models.CASCADE, related_name="cart", null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_cart"


class CartLine(models.Model):
    public_id = models.CharField(max_length=64, unique=True)
    cart = models.ForeignKey(Cart, on_delete=models.CASCADE, related_name="lines")
    variant = models.ForeignKey(Variant, on_delete=models.CASCADE, related_name="cart_lines")
    quantity = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_cart_line"
        constraints = [
            models.UniqueConstraint(fields=["cart", "variant"], name="sf_cartline_cart_variant_uniq"),
            models.CheckConstraint(check=models.Q(quantity__gt=0), name="sf_cartline_quantity_gt_zero"),
        ]


class Order(models.Model):
    STATUS_PLACED = "placed"
    STATUS_PROCESSING = "processing"
    STATUS_SHIPPED = "shipped"
    STATUS_DELIVERED = "delivered"
    STATUS_CANCELLED = "cancelled"
    STATUS_CHOICES = [
        (STATUS_PLACED, "Placed"),
        (STATUS_PROCESSING, "Processing"),
        (STATUS_SHIPPED, "Shipped"),
        (STATUS_DELIVERED, "Delivered"),
        (STATUS_CANCELLED, "Cancelled"),
    ]
    PAYMENT_PENDING = "pending"
    PAYMENT_PAID = "paid"
    PAYMENT_REFUNDED = "refunded"
    PAYMENT_CHOICES = [
        (PAYMENT_PENDING, "Pending"),
        (PAYMENT_PAID, "Paid"),
        (PAYMENT_REFUNDED, "Refunded"),
    ]

    public_id = models.CharField(max_length=64, unique=True)
    number = models.CharField(max_length=40, unique=True)
    customer = models.ForeignKey(
        Customer, on_delete=models.SET_NULL, related_name="orders", null=True, blank=True
    )
    confirmation_token_hash = models.CharField(max_length=64, unique=True)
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
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_PLACED)
    payment_status = models.CharField(
        max_length=20, choices=PAYMENT_CHOICES, default=PAYMENT_PENDING
    )
    placed_at = models.DateTimeField()
    subtotal_amount = models.BigIntegerField(default=0)
    shipping_amount = models.BigIntegerField(default=0)
    tax_amount = models.BigIntegerField(default=0)
    total_amount = models.BigIntegerField(default=0)
    currency = models.CharField(max_length=3)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_order"
        indexes = [
            models.Index(fields=["customer", "placed_at"], name="sf_order_customer_placed_idx"),
            models.Index(fields=["placed_at"], name="sf_order_placed_idx"),
        ]
        ordering = ["-placed_at", "-id"]

    def __str__(self) -> str:
        return self.number


class OrderLine(models.Model):
    public_id = models.CharField(max_length=64, unique=True)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="lines")
    product_slug = models.SlugField(max_length=140)
    product_name = models.CharField(max_length=200)
    variant_title = models.CharField(max_length=160)
    sku = models.CharField(max_length=80)
    image = models.JSONField(null=True, blank=True)
    unit_price_amount = models.BigIntegerField(default=0)
    quantity = models.PositiveIntegerField()
    line_total_amount = models.BigIntegerField(default=0)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "storefront_order_line"
        ordering = ["position", "id"]
        constraints = [
            models.CheckConstraint(check=models.Q(quantity__gt=0), name="sf_orderline_quantity_gt_zero"),
        ]


class CheckoutIdempotency(models.Model):
    key = models.CharField(max_length=200, unique=True)
    request_hash = models.CharField(max_length=64)
    response_body = models.JSONField()
    status = models.PositiveSmallIntegerField(default=201)
    order = models.ForeignKey(Order, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()

    class Meta:
        db_table = "storefront_checkout_idempotency"
        indexes = [models.Index(fields=["expires_at"], name="sf_idempotency_expiry_idx")]


class NewsletterSubscriber(models.Model):
    email = models.EmailField(max_length=254, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "storefront_newsletter_subscriber"


class LoginAttempt(models.Model):
    email = models.EmailField(max_length=254)
    occurred_at = models.DateTimeField(auto_now_add=True)
    successful = models.BooleanField(default=False)

    class Meta:
        db_table = "storefront_login_attempt"
        indexes = [models.Index(fields=["email", "occurred_at"], name="sf_login_email_time_idx")]


class OutboxEvent(models.Model):
    """Transactional outbox entry guaranteeing at-least-once webhook delivery to Bizora."""

    STATUS_PENDING = "pending"
    STATUS_DELIVERED = "delivered"
    STATUS_FAILED = "failed"
    STATUS_CHOICES = [
        (STATUS_PENDING, "Pending"),
        (STATUS_DELIVERED, "Delivered"),
        (STATUS_FAILED, "Failed"),
    ]

    event_id = models.CharField(max_length=120, unique=True)
    event_type = models.CharField(max_length=64, db_index=True)
    aggregate_type = models.CharField(max_length=32)
    aggregate_id = models.CharField(max_length=100)
    payload = models.JSONField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_PENDING)
    attempts = models.PositiveIntegerField(default=0)
    last_error = models.TextField(blank=True, default="")
    next_attempt_at = models.DateTimeField(db_index=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "storefront_outbox_event"
        indexes = [
            models.Index(fields=["status", "next_attempt_at"], name="sf_outbox_status_next_idx"),
        ]
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return f"{self.event_type} ({self.event_id})"
