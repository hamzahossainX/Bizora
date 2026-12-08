"""Import a legacy ecommerce/backend storefront database into a Bizora business."""

from __future__ import annotations

from django.core.management.base import BaseCommand, CommandError

from app import models as core
from storefront.services.legacy_import import LegacyImporter, open_source


class Command(BaseCommand):
    help = (
        "Copy store settings, media, catalog, customers (with password hashes), orders with their "
        "back office history and newsletter subscribers from the legacy storefront database. Safe to re-run; use --dry-run first."
    )

    def add_arguments(self, parser) -> None:
        parser.add_argument("--business", required=True, help="Target business slug")
        parser.add_argument(
            "--source", required=True, help="Path to the legacy SQLite file or a postgresql:// URL"
        )
        parser.add_argument("--dry-run", action="store_true", help="Run inside a transaction and roll back")
        parser.add_argument(
            "--media-root",
            help="Legacy MEDIA_ROOT (e.g. ecommerce/backend/media) to copy uploaded admin images",
        )

    def handle(self, *args, **options) -> None:
        business = core.Business.objects.filter(slug=options["business"]).first()
        if business is None:
            raise CommandError(f"Business {options['business']!r} not found.")
        try:
            source = open_source(options["source"])
        except FileNotFoundError as exc:
            raise CommandError(str(exc)) from exc
        report = LegacyImporter(business, source, media_root=options.get("media_root")).run(dry_run=options["dry_run"])
        mode = "DRY RUN (rolled back)" if options["dry_run"] else "Imported"
        self.stdout.write(self.style.SUCCESS(f"{mode}: " + " ".join(f"{k}={v}" for k, v in report.summary().items())))
        for warning in report.warnings:
            self.stdout.write(self.style.WARNING(f"warning: {warning}"))
