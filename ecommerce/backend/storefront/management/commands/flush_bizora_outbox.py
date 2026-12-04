"""Deliver pending storefront outbox events to Bizora."""

from __future__ import annotations

from django.conf import settings
from django.core.management.base import BaseCommand

from storefront.services.webhooks import flush_pending_outbox


class Command(BaseCommand):
    help = "Flush pending transactional outbox webhook events to Bizora."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--limit",
            type=int,
            default=100,
            help="Maximum due events to process in one run (default: 100).",
        )

    def handle(self, *args, **options) -> None:
        if not settings.BIZORA_WEBHOOK_URL or not settings.BIZORA_WEBHOOK_SECRET:
            self.stdout.write(
                "BIZORA_WEBHOOK_URL / BIZORA_WEBHOOK_SECRET not configured; skipping flush."
            )
            return

        result = flush_pending_outbox(limit=options["limit"])
        self.stdout.write(
            self.style.SUCCESS(
                "Outbox flush complete: "
                f"processed={result['processed']} "
                f"delivered={result['delivered']} "
                f"retried={result['retried']} "
                f"failed={result['failed']}"
            )
        )
