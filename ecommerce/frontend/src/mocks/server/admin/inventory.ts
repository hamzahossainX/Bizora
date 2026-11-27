import { InventoryAdjustSchema } from '@/lib/admin/schemas';
import type { InventoryRow } from '@/lib/admin/types';
import { getDb, recomputeStock } from '../db';
import { apiError, json, type MockRequest, type MockResponse, queryOne, zodFields } from '../http';

export function listInventory(query?: Record<string, string | string[] | undefined>): MockResponse {
  const db = getDb();
  const q = (queryOne(query, 'q') || '').toLowerCase().trim();
  const stock = queryOne(query, 'stock');

  const rows: InventoryRow[] = [];
  for (const p of db.products) {
    const meta = db.productMeta.get(p.id);
    for (const v of p.variants) {
      if (stock && stock !== 'all' && v.stockStatus !== stock) {
        continue;
      }
      if (q) {
        const matchName = p.name.toLowerCase().includes(q);
        const matchSlug = p.slug.toLowerCase().includes(q);
        const matchSku = v.sku.toLowerCase().includes(q);
        const matchVar = v.title.toLowerCase().includes(q);
        if (!matchName && !matchSlug && !matchSku && !matchVar) {
          continue;
        }
      }

      let image = null;
      if (p.images.length > 0) {
        const firstImg = p.images[0];
        image = {
          mediaId: meta?.images[0]?.mediaId || 'med_0001',
          url: firstImg.url,
          alt: firstImg.alt,
          width: firstImg.width,
          height: firstImg.height,
        };
      }

      rows.push({
        variantId: v.id,
        productId: p.id,
        productName: p.name,
        productSlug: p.slug,
        sku: v.sku,
        variantTitle: v.title,
        image,
        availableQuantity: v.availableQuantity,
        stockStatus: v.stockStatus,
        updatedAt: meta?.updatedAt || '2026-06-01T09:00:00Z',
      });
    }
  }

  // Sorted by quantity asc, then product name
  rows.sort((a, b) => {
    if (a.availableQuantity !== b.availableQuantity) {
      return a.availableQuantity - b.availableQuantity;
    }
    return a.productName.localeCompare(b.productName);
  });

  const totalItems = rows.length;
  const pageStr = queryOne(query, 'page');
  const pageSizeStr = queryOne(query, 'pageSize');
  const page = pageStr && /^\d+$/.test(pageStr) ? Math.max(1, parseInt(pageStr, 10)) : 1;
  const pageSize =
    pageSizeStr && /^\d+$/.test(pageSizeStr)
      ? Math.min(100, Math.max(1, parseInt(pageSizeStr, 10)))
      : 25;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const offset = (page - 1) * pageSize;
  const items = rows.slice(offset, offset + pageSize);

  return json(200, {
    items,
    page,
    pageSize,
    totalItems,
    totalPages,
  });
}

export function adjust(req: MockRequest): MockResponse {
  const db = getDb();
  const parseResult = InventoryAdjustSchema.safeParse(req.body);
  if (!parseResult.success) {
    return apiError(400, 'VALIDATION_FAILED', 'Validation failed.', zodFields(parseResult.error));
  }
  const { changes } = parseResult.data;

  // Validate all first
  type Target = {
    product: (typeof db.products)[number];
    variant: (typeof db.products)[number]['variants'][number];
    newQty: number;
  };
  const targets: Target[] = [];

  for (const ch of changes) {
    let found = false;
    for (const p of db.products) {
      const v = p.variants.find((item) => item.id === ch.variantId);
      if (v) {
        targets.push({ product: p, variant: v, newQty: ch.availableQuantity });
        found = true;
        break;
      }
    }
    if (!found) {
      return apiError(404, 'VARIANT_NOT_FOUND', 'Variant not found.', null, {
        variantId: ch.variantId,
      });
    }
  }

  // Apply changes
  const now = new Date().toISOString();
  const affectedProducts = new Set<(typeof db.products)[number]>();
  const updatedRows: InventoryRow[] = [];

  for (const { product: p, variant: v, newQty } of targets) {
    v.availableQuantity = newQty;
    v.stockStatus = newQty <= 0 ? 'out_of_stock' : newQty <= 5 ? 'low_stock' : 'in_stock';
    affectedProducts.add(p);

    const meta = db.productMeta.get(p.id);
    let image = null;
    if (p.images.length > 0) {
      const firstImg = p.images[0];
      image = {
        mediaId: meta?.images[0]?.mediaId || 'med_0001',
        url: firstImg.url,
        alt: firstImg.alt,
        width: firstImg.width,
        height: firstImg.height,
      };
    }

    updatedRows.push({
      variantId: v.id,
      productId: p.id,
      productName: p.name,
      productSlug: p.slug,
      sku: v.sku,
      variantTitle: v.title,
      image,
      availableQuantity: v.availableQuantity,
      stockStatus: v.stockStatus,
      updatedAt: now,
    });
  }

  for (const p of affectedProducts) {
    recomputeStock(p);
    const meta = db.productMeta.get(p.id);
    if (meta) {
      meta.updatedAt = now;
    }
  }

  return json(200, { items: updatedRows });
}
