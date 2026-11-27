from django.contrib import admin

from storefront.models import (
    Cart,
    Category,
    CheckoutIdempotency,
    Customer,
    CustomerSession,
    HomeContent,
    NewsletterSubscriber,
    Order,
    PaymentMethod,
    Product,
    ProductImage,
    ShippingMethod,
    StoreConfig,
    Variant,
)

admin.site.register(StoreConfig)
admin.site.register(HomeContent)
admin.site.register(Category)
admin.site.register(Product)
admin.site.register(ProductImage)
admin.site.register(Variant)
admin.site.register(Customer)
admin.site.register(CustomerSession)
admin.site.register(Cart)
admin.site.register(Order)
admin.site.register(CheckoutIdempotency)
admin.site.register(NewsletterSubscriber)
admin.site.register(ShippingMethod)
admin.site.register(PaymentMethod)
