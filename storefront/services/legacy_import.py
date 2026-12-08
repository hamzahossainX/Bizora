"""Import a legacy ``ecommerce/backend`` storefront database into a Bizora business.

Idempotent: every row is upserted by its legacy public id, and canonical records created earlier by
the signed webhook sync are reused through the storefront ``IntegrationConnection`` references
(products, variants, customers and orders all used the legacy public ids as external ids).
Customer password hashes are copied verbatim, so shoppers keep their logins.
"""

from __future__ import annotations

import sqlite3
from collections import defaultdict
from contextlib import closing
from dataclasses import dataclass, field
from datetime import datetime, timezone as dt_timezone
from pathlib import Path
from typing import Any, Iterable, Protocol

from django.db import transaction
from django.utils import timezone

from app import models as core
from app.integrations.storefront.sync import create_canonical_order
from django.core.files.base import ContentFile

from storefront.models import (
    CustomerAccount,
    NewsletterSubscriber,
    StorefrontMedia,
    StorefrontOrder,
    StorefrontOrderEvent,
    StorefrontSettings,
)
from storefront.services.catalog_sync import upsert_category, upsert_product
from storefront.services.customers import resolve_customer
from storefront.services.provisioning import enable_storefront

TABLES = (
    "storefront_store_config",
    "storefront_shipping_method",
    "storefront_payment_method",
    "storefront_country",
    "storefront_home_content",
    "storefront_category",
    "storefront_product",
    "storefront_product_image",
    "storefront_variant",
    "storefront_customer",
    "storefront_order",
    "storefront_order_line",
    "storefront_newsletter_subscriber",
    # Back office tables (optional: older legacy databases may not have them).
    "backoffice_media",
    "backoffice_order_event",
    "backoffice_staff_user",
)
OPTIONAL_TABLES = {"backoffice_media", "backoffice_order_event", "backoffice_staff_user"}


class Source(Protocol):
    def rows(self, table: str) -> list[dict[str, Any]]: ...


class SqliteSource:
    def __init__(self, path: str | Path) -> None:
        self.path = str(path)

    def rows(self, table: str) -> list[dict[str, Any]]:
        if table not in TABLES:
            raise ValueError(f"Unknown legacy table {table!r}")
        with closing(sqlite3.connect(f"file:{self.path}?mode=ro", uri=True)) as conn:
            conn.row_factory = sqlite3.Row
            return [dict(row) for row in conn.execute(f'SELECT * FROM "{table}" ORDER BY id')]


class PostgresSource:
    def __init__(self, url: str, schema: str | None = None) -> None:
        self.url = url
        self.schema = schema

    def rows(self, table: str) -> list[dict[str, Any]]:
        import psycopg
        from psycopg import sql
        from psycopg.rows import dict_row

        if table not in TABLES:
            raise ValueError(f"Unknown legacy table {table!r}")
        name = sql.Identifier(self.schema, table) if self.schema else sql.Identifier(table)
        with psycopg.connect(self.url, row_factory=dict_row) as conn:
            return list(conn.execute(sql.SQL("SELECT * FROM {} ORDER BY id").format(name)))


def open_source(location: str) -> Source:
    if location.startswith(("postgres://", "postgresql://")):
        return PostgresSource(location)
    path = Path(location)
    if not path.is_file():
        raise FileNotFoundError(f"Legacy database not found: {location}")
    return SqliteSource(path)


@dataclass
class ImportReport:
    counts: dict[str, int] = field(default_factory=lambda: defaultdict(int))
    warnings: list[str] = field(default_factory=list)

    def add(self, key: str, amount: int = 1) -> None:
        self.counts[key] += amount

    def summary(self) -> dict[str, int]:
        return dict(sorted(self.counts.items()))


def _json(value: Any) -> Any:
    if isinstance(value, str):
        import json

        try:
            return json.loads(value)
        except ValueError:
            return value
    return value


def _dt(value: Any) -> datetime | None:
    if value is None or isinstance(value, datetime):
        return value
    parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=dt_timezone.utc)


def _iso(value: Any) -> str | None:
    parsed = _dt(value)
    return parsed.isoformat() if parsed else None


def _group(rows: Iterable[dict[str, Any]], key: str) -> dict[Any, list[dict[str, Any]]]:
    grouped: dict[Any, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        grouped[row[key]].append(row)
    for items in grouped.values():
        items.sort(key=lambda row: (row.get("position", 0), row["id"]))
    return grouped


def _money(amount: int | None, currency: str) -> dict[str, Any] | None:
    return None if amount is None else {"amount": int(amount), "currency": currency}


class LegacyImporter:
    def __init__(self, business: core.Business, source: Source, *, media_root: str | Path | None = None) -> None:
        self.business = business
        self.source = source
        self.media_root = Path(media_root) if media_root else None
        self.report = ImportReport()
        self.imported_media: set[str] = set()
        self.created_orders: dict[Any, StorefrontOrder] = {}

    def _optional_rows(self, table: str) -> list[dict[str, Any]]:
        try:
            return self.source.rows(table)
        except Exception:  # missing table in an older legacy schema
            return []

    @transaction.atomic
    def run(self, *, dry_run: bool = False) -> ImportReport:
        store = self._import_store()
        self._import_media(dry_run=dry_run)
        self._import_catalog(store)
        accounts = self._import_customers(store)
        self._import_orders(store, accounts)
        self._import_order_events()
        self._import_newsletter()
        self._report_staff()
        if dry_run:
            transaction.set_rollback(True)
        return self.report

    # -- media -----------------------------------------------------------------------------
    def _import_media(self, *, dry_run: bool) -> None:
        """Keep legacy media ids, so ``/api/store/media/<id>`` URLs keep resolving."""
        existing = set(StorefrontMedia.objects.filter(business=self.business).values_list("public_id", flat=True))
        for row in self._optional_rows("backoffice_media"):
            public_id = row["public_id"]
            if public_id in existing:
                self.imported_media.add(public_id)
                self.report.add("media_existing")
                continue
            media = StorefrontMedia(
                business=self.business,
                public_id=public_id,
                url=row.get("url") or "",
                alt=row.get("alt") or "",
                width=row.get("width") or 1,
                height=row.get("height") or 1,
                content_type=row.get("content_type") or "",
                size_bytes=row.get("size_bytes") or 0,
                filename=row.get("filename") or "",
            )
            relative = row.get("file")
            if relative and not media.url:
                source_file = (self.media_root / relative) if self.media_root else None
                if source_file is None or not source_file.is_file():
                    self.report.warnings.append(
                        f"Media {public_id} file {relative!r} not found; pass --media-root with the legacy MEDIA_ROOT."
                    )
                    continue
                if not dry_run:  # files are not transactional; keep dry runs free of side effects
                    extension = source_file.suffix.lower() or ".bin"
                    media.file.save(f"{public_id}{extension}", ContentFile(source_file.read_bytes()), save=False)
            media.save()
            self.imported_media.add(public_id)
            self.report.add("media")

    # -- store -----------------------------------------------------------------------------
    def _import_store(self) -> StorefrontSettings:
        configs = self.source.rows("storefront_store_config")
        if not configs:
            raise ValueError("Legacy database has no store configuration.")
        config = configs[0]
        currency = config["currency"]
        if currency != self.business.currency:
            self.report.warnings.append(
                f"Legacy currency {currency} differs from business currency {self.business.currency}; "
                "amounts are imported unchanged."
            )
        store_data = {
            "name": config["name"],
            "tagline": config["tagline"],
            "locale": config["locale"],
            "supportEmail": config["support_email"],
            "taxRateBps": config["tax_rate_bps"],
            "taxLabel": config["tax_label"],
            "maxQuantityPerLine": config["max_quantity_per_line"],
            "freeShippingThreshold": _money(config["free_shipping_threshold_amount"], currency),
            "shippingMethods": [
                {
                    "id": row["external_id"],
                    "label": row["label"],
                    "description": row["description"],
                    "price": _money(row["price_amount"], currency),
                    "freeOverThreshold": bool(row["free_over_threshold"]),
                    "estimatedDays": {"min": row["estimated_min_days"], "max": row["estimated_max_days"]},
                }
                for row in sorted(self.source.rows("storefront_shipping_method"), key=lambda r: (r["position"], r["id"]))
                if row.get("is_active", True)
            ],
            "paymentMethods": [
                {"id": row["external_id"], "label": row["label"], "description": row["description"], "enabled": bool(row["enabled"])}
                for row in sorted(self.source.rows("storefront_payment_method"), key=lambda r: (r["position"], r["id"]))
            ],
            "countries": [
                {"code": row["code"], "name": row["name"]}
                for row in sorted(self.source.rows("storefront_country"), key=lambda r: (r["position"], r["id"]))
            ],
        }
        homes = self.source.rows("storefront_home_content")
        store = enable_storefront(self.business, store_data=store_data, home_content=_json(homes[0]["content"]) if homes else None)
        self.report.add("store")
        return store

    # -- catalog ---------------------------------------------------------------------------
    def _import_catalog(self, store: StorefrontSettings) -> None:
        currency = store.currency
        categories = {}
        for row in self.source.rows("storefront_category"):
            categories[row["id"]] = upsert_category(
                self.business,
                {
                    "id": row["public_id"],
                    "slug": row["slug"],
                    "name": row["name"],
                    "description": row["description"],
                    "image": _json(row["image"]),
                    "position": row["position"],
                },
            )
            self.report.add("categories")

        images = _group(self.source.rows("storefront_product_image"), "product_id")
        variants = _group(self.source.rows("storefront_variant"), "product_id")
        for row in self.source.rows("storefront_product"):
            category = categories[row["category_id"]]
            product_variants = variants.get(row["id"], [])
            if not product_variants:
                self.report.warnings.append(f"Product {row['public_id']} has no variants; skipped.")
                continue
            data = {
                "id": row["public_id"],
                "slug": row["slug"],
                "name": row["name"],
                "subtitle": row["subtitle"],
                "category": {"slug": category.slug, "name": category.name},
                "price": _money(row["price_amount"], currency),
                "compareAtPrice": _money(row["compare_at_amount"], currency),
                "badges": _json(row["badges"]),
                "swatches": _json(row["swatches"]),
                "description": _json(row["description"]),
                "details": _json(row["details"]),
                "options": _json(row["options"]),
                "defaultVariantId": row["default_variant_id"],
                "createdAt": _iso(row["created_at"]),
                "images": [
                    {"url": img["url"], "alt": img["alt"], "width": img["width"], "height": img["height"], "mediaId": img["media_id"]}
                    for img in images.get(row["id"], [])
                ],
                "variants": [
                    {
                        "id": var["public_id"],
                        "sku": var["sku"],
                        "title": var["title"],
                        "options": _json(var["options"]),
                        "price": _money(var["price_amount"], currency),
                        "compareAtPrice": _money(var["compare_at_amount"], currency),
                        "availableQuantity": var["available_quantity"],
                    }
                    for var in product_variants
                ],
            }
            upsert_product(store, data, position=row["position"], published=bool(row["is_active"]))
            self.report.add("products")
            self.report.add("variants", len(product_variants))
            for img in images.get(row["id"], []):
                url = str(img["url"])
                media_id = url.rstrip("/").rsplit("/", 1)[-1]
                if url.startswith(("/api/store/media/", "/v1/media/")) and media_id not in self.imported_media:
                    self.report.warnings.append(
                        f"Product {row['public_id']} image {img['url']} is served by the legacy backend; "
                        "copy the media file before retiring it."
                    )

    # -- customers -------------------------------------------------------------------------
    def _import_customers(self, store: StorefrontSettings) -> dict[int, CustomerAccount]:
        accounts: dict[int, CustomerAccount] = {}
        for row in self.source.rows("storefront_customer"):
            email = str(row["email"]).strip().lower()
            account = CustomerAccount.objects.filter(business=self.business, public_id=row["public_id"]).first()
            if account is None:
                account = CustomerAccount.objects.filter(business=self.business, email=email).first()
            if account is not None:
                accounts[row["id"]] = account
                self.report.add("customers_existing")
                continue
            customer = resolve_customer(
                store,
                email=email,
                first_name=row["first_name"],
                last_name=row["last_name"],
                external_id=row["public_id"],
            )
            accounts[row["id"]] = CustomerAccount.objects.create(
                business=self.business,
                customer=customer,
                public_id=row["public_id"],
                email=email,
                first_name=row["first_name"],
                last_name=row["last_name"],
                password=row["password"],
                is_active=bool(row["is_active"]),
                created_at=_dt(row["created_at"]) or timezone.now(),
            )
            self.report.add("customers")
        return accounts

    # -- orders ----------------------------------------------------------------------------
    def _import_orders(self, store: StorefrontSettings, accounts: dict[int, CustomerAccount]) -> None:
        lines_by_order = _group(self.source.rows("storefront_order_line"), "order_id")
        for row in self.source.rows("storefront_order"):
            if StorefrontOrder.objects.filter(business=self.business, public_id=row["public_id"]).exists():
                self.report.add("orders_existing")
                continue
            lines = lines_by_order.get(row["id"], [])
            if not lines:
                self.report.warnings.append(f"Order {row['number']} has no lines; skipped.")
                continue
            account = accounts.get(row["customer_id"]) if row["customer_id"] else None
            address = _json(row["shipping_address"])
            snapshot_lines = [
                {
                    "productName": line["product_name"],
                    "variantTitle": line["variant_title"],
                    "sku": line["sku"],
                    "quantity": line["quantity"],
                    "unitPriceAmount": line["unit_price_amount"],
                    "lineTotalAmount": line["line_total_amount"],
                    "metadata": {
                        "publicId": line["public_id"],
                        "productSlug": line["product_slug"],
                        "image": _json(line["image"]),
                        "position": line["position"],
                    },
                }
                for line in lines
            ]
            placed_at = _dt(row["placed_at"]) or timezone.now()
            order = core.Order.objects.filter(
                integration_connection=store.connection, external_order_id=row["public_id"]
            ).first()
            if order is None:
                if account is not None:
                    customer = account.customer
                else:
                    customer = resolve_customer(
                        store,
                        email=row["email"],
                        phone=row["phone"],
                        first_name=(address or {}).get("firstName"),
                        last_name=(address or {}).get("lastName"),
                    )
                order, _ = create_canonical_order(
                    self.business,
                    store.connection,
                    {
                        "externalId": row["public_id"],
                        "number": row["number"],
                        "status": row["status"],
                        "paymentStatus": row["payment_status"],
                        "currency": row["currency"],
                        "placedAt": placed_at.isoformat(),
                        "subtotalAmount": row["subtotal_amount"],
                        "shippingAmount": row["shipping_amount"],
                        "taxAmount": row["tax_amount"],
                        "totalAmount": row["total_amount"],
                        "shippingAddress": address,
                        "shippingMethodId": row["shipping_method_id"],
                        "shippingMethodLabel": row["shipping_method_label"],
                        "paymentMethodId": row["payment_method_id"],
                        "paymentMethodLabel": row["payment_method_label"],
                        "note": row["note"],
                        "lines": snapshot_lines,
                    },
                    occurred_at=placed_at,
                    history_source="STOREFRONT_IMPORT",
                    customer=customer,
                )
                self.report.add("orders")
            else:
                self._enrich_items(order, snapshot_lines)
                self.report.add("orders_reused")

            self.created_orders[row["id"]] = StorefrontOrder.objects.create(
                business=self.business,
                order=order,
                account=account,
                public_id=row["public_id"],
                number=row["number"],
                confirmation_token_hash=row["confirmation_token_hash"],
                email=row["email"],
                phone=row["phone"],
                shipping_address=address,
                shipping_method_id=row["shipping_method_id"],
                shipping_method_label=row["shipping_method_label"],
                shipping_method_price_amount=row["shipping_method_price_amount"],
                payment_method_id=row["payment_method_id"],
                payment_method_label=row["payment_method_label"],
                note=row["note"],
                staff_note=row.get("staff_note"),
                placed_at=placed_at,
            )

    @staticmethod
    def _enrich_items(order: core.Order, snapshot_lines: list[dict[str, Any]]) -> None:
        """Add storefront presentation metadata to items the webhook created earlier."""
        by_sku = {line["sku"]: line for line in snapshot_lines}
        for item in order.orderitem_set.all():
            line = by_sku.get(item.sku)
            if line is None:
                continue
            item.metadata = {**(item.metadata or {}), "variantTitle": line["variantTitle"], **line["metadata"]}
            item.save(update_fields=["metadata"])

    # -- back office history and staff ------------------------------------------------------
    def _import_order_events(self) -> None:
        """Admin activity of orders imported in this run (``placed`` is derived, not stored)."""
        for row in self._optional_rows("backoffice_order_event"):
            sf_order = self.created_orders.get(row["order_id"])
            if sf_order is None or row["event_type"] == "placed":
                continue
            StorefrontOrderEvent.objects.create(
                order=sf_order,
                occurred_at=_dt(row["occurred_at"]) or sf_order.placed_at,
                event_type=row["event_type"],
                from_status=row.get("from_status"),
                to_status=row.get("to_status"),
                actor=row.get("actor"),
                note=row.get("note"),
            )
            self.report.add("order_events")

    def _report_staff(self) -> None:
        staff = [row for row in self._optional_rows("backoffice_staff_user") if row.get("is_active", True)]
        if staff:
            self.report.warnings.append(
                f"{len(staff)} legacy back office staff account(s) were not imported. Staff sign in with their "
                "Bizora user; add each person as a member of this business (OWNER/MANAGER/OPERATOR = admin, "
                "other roles = read-only)."
            )

    # -- newsletter ------------------------------------------------------------------------
    def _import_newsletter(self) -> None:
        for row in self.source.rows("storefront_newsletter_subscriber"):
            _, created = NewsletterSubscriber.objects.get_or_create(
                business=self.business, email=str(row["email"]).strip().lower()
            )
            self.report.add("newsletter" if created else "newsletter_existing")
