"""Enable the native storefront channel for one business."""

from __future__ import annotations

from django.core.management.base import BaseCommand, CommandError

from app import models as core
from storefront.services.provisioning import enable_storefront


class Command(BaseCommand):
    help = (
        "Enable the storefront for a business: settings, storefront IntegrationConnection, "
        "shipping/payment methods, countries and home content (from the bundled fixtures)."
    )

    def add_arguments(self, parser) -> None:
        parser.add_argument("--business", required=True, help="Business slug")

    def handle(self, *args, **options) -> None:
        business = core.Business.objects.filter(slug=options["business"]).first()
        if business is None:
            raise CommandError(f"Business {options['business']!r} not found.")
        store = enable_storefront(business)
        self.stdout.write(
            self.style.SUCCESS(
                f"Storefront enabled for business={business.id} slug={business.slug} "
                f"connection={store.connection_id}. API base: /storefront/{business.slug}/v1"
            )
        )
