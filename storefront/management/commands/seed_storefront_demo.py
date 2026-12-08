"""Seed the bundled Karughor demo storefront into a Bizora business (local development only)."""

from __future__ import annotations

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from app import models as core
from storefront.services import demo_seed


class Command(BaseCommand):
    help = (
        "Load the Karughor demo storefront (settings, home, categories, products, demo customer and "
        "orders) into a business. Refuses to run when DEBUG is off unless --allow-production is given."
    )

    def add_arguments(self, parser) -> None:
        parser.add_argument("--business", required=True, help="Business slug")
        parser.add_argument("--create-business", action="store_true", help="Create the business if missing")
        parser.add_argument("--allow-production", action="store_true")
        parser.add_argument(
            "--with-staff",
            action="store_true",
            help="Also create the demo back office users admin@aurelo.test (MANAGER) and viewer@aurelo.test (VIEWER)",
        )

    def handle(self, *args, **options) -> None:
        if not settings.DEBUG and not options["allow_production"]:
            raise CommandError("Demo data is for local development. Pass --allow-production to override.")
        slug = options["business"]
        business = core.Business.objects.filter(slug=slug).first()
        if business is None:
            if not options["create_business"]:
                raise CommandError(f"Business {slug!r} not found (use --create-business).")
            business = core.Business.objects.create(name="Karughor", slug=slug, currency="BDT")
        with transaction.atomic():
            summary = demo_seed.seed(business)
            if options["with_staff"]:
                summary["staff_created"] = len(demo_seed.seed_staff(business))
        self.stdout.write(
            self.style.SUCCESS(
                "Storefront demo seeded: "
                + " ".join(f"{key}={value}" for key, value in summary.items())
                + f". API base: /storefront/{business.slug}/v1"
            )
        )
