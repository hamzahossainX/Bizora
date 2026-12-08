from django.apps import AppConfig


class StorefrontConfig(AppConfig):
    """Native storefront sales channel served directly from Bizora canonical data."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "storefront"
    verbose_name = "Storefront channel"
