import { ProductInputSchema } from '@/lib/admin/schemas';
import type { AdminProduct, AdminProductListItem, ProductInput } from '@/lib/admin/types';
import type { Product } from '@/lib/api/types';
import { getDb, recomputeStock } from '../db';
import { apiError, json, type MockRequest, type MockResponse, queryOne, zodFields } from '../http';

function getAllProducts(): { product: Product; isArchived: boolean }[] {
  const db = getDb();
  const list: { product: Product; isArchived: boolean }[] = [];
  for (const p of db.products) {
    list.push({ product: p, isArchived: false });
  }
  for (const p of db.archivedProducts) {
    list.push({ product: p, isArchived: true });
  }
  return list;
}

export function toAdminListItem(p: Product, isArchived: boolean): AdminProductListItem {
  const db = getDb();
  const meta = db.productMeta.get(p.id);
  const totalStock = p.variants.reduce((sum, v) => sum + (v.availableQuantity || 0), 0);

  const cat = db.categories.items.find(
    (c) => c.slug === p.category.slug || ('id' in p.category && p.category.id === c.id),
  );
  const catId =
    ('id' in p.category && typeof p.category.id === 'string' ? p.category.id : null) ||
    cat?.id ||
    `cat_${p.category.slug}`;

  let image = null;
  if (meta?.images && meta.images.length > 0) {
    const firstImg = meta.images[0];
    const m = db.media.find((x) => x.id === firstImg.mediaId);
    if (m) {
      image = {
        mediaId: m.id,
        url: m.url,
        alt: firstImg.alt,
        width: m.width,
        height: m.height,
      };
    }
  } else if (p.images.length > 0) {
    image = {
      mediaId: 'med_0001',
      url: p.images[0].url,
      alt: p.images[0].alt,
      width: p.images[0].width,
      height: p.images[0].height,
    };
  }

  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    subtitle: p.subtitle,
    category: {
      id: catId,
      slug: p.category.slug,
      name: p.category.name,
    },
    price: p.price,
    compareAtPrice: p.compareAtPrice,
    image,
    badges: p.badges,
    isActive: !isArchived,
    stockStatus: p.stockStatus,
    totalStock,
    variantCount: p.variants.length,
    updatedAt: meta?.updatedAt || '2026-06-01T09:00:00Z',
  };
}

export function toAdminProduct(p: Product, isArchived: boolean): AdminProduct {
  const db = getDb();
  const meta = db.productMeta.get(p.id);

  const cat = db.categories.items.find(
    (c) => c.slug === p.category.slug || ('id' in p.category && p.category.id === c.id),
  );
  const catId =
    ('id' in p.category && typeof p.category.id === 'string' ? p.category.id : null) ||
    cat?.id ||
    `cat_${p.category.slug}`;

  const images =
    meta?.images.map((img) => {
      const m = db.media.find((x) => x.id === img.mediaId);
      return {
        mediaId: img.mediaId,
        url: m?.url || '',
        alt: img.alt,
        width: m?.width || 1600,
        height: m?.height || 2000,
      };
    }) || [];

  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    subtitle: p.subtitle,
    categoryId: catId,
    defaultVariantId: p.defaultVariantId,
    description: p.description,
    details: p.details,
    badges: p.badges,
    isActive: !isArchived,
    position: meta?.position ?? 0,
    options: p.options,
    variants: p.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      title: v.title,
      options: v.options,
      price: v.price,
      compareAtPrice: v.compareAtPrice,
      availableQuantity: v.availableQuantity,
      stockStatus: v.stockStatus,
    })),
    images,
    price: p.price,
    compareAtPrice: p.compareAtPrice,
    stockStatus: p.stockStatus,
    storefrontUrl: `/products/${p.slug}`,
    createdAt: meta?.createdAt || '2026-06-01T09:00:00Z',
    updatedAt: meta?.updatedAt || '2026-06-01T09:00:00Z',
  };
}

export function listProducts(query?: Record<string, string | string[] | undefined>): MockResponse {
  const all = getAllProducts();
  const db = getDb();

  const q = (queryOne(query, 'q') || '').toLowerCase().trim();
  const categorySlug = queryOne(query, 'category');
  const status = queryOne(query, 'status') || 'all'; // active | archived | all
  const stock = queryOne(query, 'stock'); // in_stock | low_stock | out_of_stock
  const sort = queryOne(query, 'sort') || 'updated-desc';

  const filtered = all.filter(({ product: p, isArchived }) => {
    if (status === 'active' && isArchived) return false;
    if (status === 'archived' && !isArchived) return false;

    if (categorySlug && p.category.slug !== categorySlug) return false;
    if (stock && p.stockStatus !== stock) return false;

    if (q) {
      const matchName = p.name.toLowerCase().includes(q);
      const matchSub = p.subtitle.toLowerCase().includes(q);
      const matchSlug = p.slug.toLowerCase().includes(q);
      const matchSku = p.variants.some((v) => v.sku.toLowerCase().includes(q));
      if (!matchName && !matchSub && !matchSlug && !matchSku) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    const metaA = db.productMeta.get(a.product.id);
    const metaB = db.productMeta.get(b.product.id);
    const timeA = metaA?.updatedAt ? new Date(metaA.updatedAt).getTime() : 0;
    const timeB = metaB?.updatedAt ? new Date(metaB.updatedAt).getTime() : 0;

    if (sort === 'updated-desc') {
      return timeB - timeA;
    }
    if (sort === 'name-asc') {
      return a.product.name.localeCompare(b.product.name);
    }
    if (sort === 'price-asc') {
      return a.product.price.amount - b.product.price.amount;
    }
    if (sort === 'price-desc') {
      return b.product.price.amount - a.product.price.amount;
    }
    if (sort === 'stock-asc') {
      const stockA = a.product.variants.reduce((sum, v) => sum + v.availableQuantity, 0);
      const stockB = b.product.variants.reduce((sum, v) => sum + v.availableQuantity, 0);
      return stockA - stockB;
    }
    return 0;
  });

  const totalItems = filtered.length;
  const pageStr = queryOne(query, 'page');
  const pageSizeStr = queryOne(query, 'pageSize');
  const page = pageStr && /^\d+$/.test(pageStr) ? Math.max(1, parseInt(pageStr, 10)) : 1;
  const pageSize =
    pageSizeStr && /^\d+$/.test(pageSizeStr)
      ? Math.min(100, Math.max(1, parseInt(pageSizeStr, 10)))
      : 25;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const offset = (page - 1) * pageSize;
  const pageItems = filtered.slice(offset, offset + pageSize);

  const items = pageItems.map(({ product: p, isArchived }) => toAdminListItem(p, isArchived));

  return json(200, {
    items,
    page,
    pageSize,
    totalItems,
    totalPages,
  });
}

export function getProduct(id: string): MockResponse {
  const all = getAllProducts();
  const match = all.find((x) => x.product.id === id);
  if (!match) {
    return apiError(404, 'NOT_FOUND', 'Product not found.');
  }
  return json(200, toAdminProduct(match.product, match.isArchived));
}

function buildStorefrontProduct(
  id: string,
  input: ProductInput,
  position: number,
  createdAt: string,
): { product: Product; mediaList: { mediaId: string; alt: string }[] } {
  const db = getDb();
  const cat = db.categories.items.find(
    (c) => c.id === input.categoryId || c.slug === input.categoryId,
  );

  const images = input.images.map((img) => {
    const m = db.media.find((x) => x.id === img.mediaId)!;
    return {
      url: m.url,
      alt: img.alt,
      width: m.width,
      height: m.height,
    };
  });

  const swatches: { label: string; swatch: string }[] = [];
  const colorOpt = input.options.find((o) => o.name.toLowerCase() === 'color');
  if (colorOpt) {
    for (const v of colorOpt.values) {
      if (v.swatch) {
        swatches.push({ label: v.label, swatch: v.swatch });
      }
    }
  }

  const variants = input.variants.map((v) => {
    const title = Object.values(v.options).join(' / ') || 'Default';
    const optSlug = Object.values(v.options)
      .map((val) => val.toLowerCase().replace(/[^a-z0-9]+/g, '-'))
      .join('_');
    const varId = v.id || `var_${input.slug}_${optSlug || 'default'}`;
    const stockStatus =
      v.availableQuantity <= 0
        ? 'out_of_stock'
        : v.availableQuantity <= 5
          ? 'low_stock'
          : 'in_stock';

    return {
      id: varId,
      sku: v.sku,
      title,
      options: v.options,
      price: v.price,
      compareAtPrice: v.compareAtPrice || null,
      availableQuantity: v.availableQuantity,
      stockStatus: stockStatus as 'in_stock' | 'low_stock' | 'out_of_stock',
    };
  });

  const product: Product = {
    id,
    slug: input.slug,
    name: input.name,
    subtitle: input.subtitle,
    category: {
      slug: cat!.slug,
      name: cat!.name,
    },
    defaultVariantId: variants[0]?.id || '',
    description: input.description,
    details: input.details,
    badges: input.badges as ('new' | 'sale' | 'bestseller')[],
    options: input.options.map((opt) => ({
      name: opt.name,
      values: opt.values.map((val) => ({
        label: val.label,
        swatch: val.swatch || null,
      })),
    })),
    variants,
    images,
    price: variants[0]?.price || { amount: 0, currency: 'BDT' },
    compareAtPrice: variants[0]?.compareAtPrice || null,
    stockStatus: 'in_stock',
    swatches,
    createdAt,
  };

  recomputeStock(product);
  return { product, mediaList: input.images };
}

export function createProduct(req: MockRequest): MockResponse {
  const db = getDb();
  const parseResult = ProductInputSchema.safeParse(req.body);
  if (!parseResult.success) {
    return apiError(400, 'VALIDATION_FAILED', 'Validation failed.', zodFields(parseResult.error));
  }
  const input = parseResult.data;

  // Category existence
  const cat = db.categories.items.find(
    (c) => c.id === input.categoryId || c.slug === input.categoryId,
  );
  if (!cat) {
    return apiError(400, 'VALIDATION_FAILED', 'Category does not exist.', {
      categoryId: ['Category does not exist.'],
    });
  }

  // Media existence
  for (let i = 0; i < input.images.length; i++) {
    const img = input.images[i];
    if (!db.media.some((m) => m.id === img.mediaId)) {
      return apiError(400, 'VALIDATION_FAILED', 'Media not found.', {
        [`images.${i}.mediaId`]: ['Media not found.'],
      });
    }
  }

  const all = getAllProducts();

  // Slug check
  if (all.some((x) => x.product.slug === input.slug)) {
    return apiError(409, 'SLUG_TAKEN', 'This URL slug is already used.', {
      slug: ['This URL slug is already used.'],
    });
  }

  // SKU check
  for (let i = 0; i < input.variants.length; i++) {
    const v = input.variants[i];
    const skuLower = v.sku.toLowerCase();
    for (const { product: existingProd } of all) {
      if (existingProd.variants.some((ev) => ev.sku.toLowerCase() === skuLower)) {
        return apiError(409, 'SKU_TAKEN', 'This SKU is already used.', {
          [`variants.${i}.sku`]: ['This SKU is already used.'],
        });
      }
    }
  }

  // Generate ID prod_025+
  let maxSeq = 24;
  for (const { product: p } of all) {
    const m = p.id.match(/^prod_(\d+)$/);
    if (m) {
      const s = parseInt(m[1], 10);
      if (s > maxSeq) maxSeq = s;
    }
  }
  const newId = `prod_${String(maxSeq + 1).padStart(3, '0')}`;
  const now = new Date().toISOString();

  const { product, mediaList } = buildStorefrontProduct(newId, input, all.length, now);

  db.productMeta.set(newId, {
    isActive: input.isActive,
    position: all.length,
    createdAt: now,
    updatedAt: now,
    images: mediaList,
  });

  if (input.isActive) {
    db.products.push(product);
  } else {
    db.archivedProducts.push(product);
  }

  return json(201, toAdminProduct(product, !input.isActive));
}

export function updateProduct(req: MockRequest, id: string): MockResponse {
  const db = getDb();
  const all = getAllProducts();
  const match = all.find((x) => x.product.id === id);
  if (!match) {
    return apiError(404, 'NOT_FOUND', 'Product not found.');
  }

  const meta = db.productMeta.get(id);
  const current = toAdminProduct(match.product, match.isArchived);

  const parseResult = ProductInputSchema.safeParse(req.body);
  if (!parseResult.success) {
    return apiError(400, 'VALIDATION_FAILED', 'Validation failed.', zodFields(parseResult.error));
  }
  const input = parseResult.data;

  // Stale write check
  if (input.expectedUpdatedAt && meta?.updatedAt && input.expectedUpdatedAt !== meta.updatedAt) {
    return apiError(
      409,
      'STALE_WRITE',
      'Someone else changed this while you were editing. Review the latest version.',
      null,
      { current },
    );
  }

  // Category existence
  const cat = db.categories.items.find(
    (c) => c.id === input.categoryId || c.slug === input.categoryId,
  );
  if (!cat) {
    return apiError(400, 'VALIDATION_FAILED', 'Category does not exist.', {
      categoryId: ['Category does not exist.'],
    });
  }

  // Media existence
  for (let i = 0; i < input.images.length; i++) {
    const img = input.images[i];
    if (!db.media.some((m) => m.id === img.mediaId)) {
      return apiError(400, 'VALIDATION_FAILED', 'Media not found.', {
        [`images.${i}.mediaId`]: ['Media not found.'],
      });
    }
  }

  // Slug check
  if (all.some((x) => x.product.slug === input.slug && x.product.id !== id)) {
    return apiError(409, 'SLUG_TAKEN', 'This URL slug is already used.', {
      slug: ['This URL slug is already used.'],
    });
  }

  // SKU check
  for (let i = 0; i < input.variants.length; i++) {
    const v = input.variants[i];
    const skuLower = v.sku.toLowerCase();
    for (const { product: existingProd } of all) {
      if (existingProd.id === id) continue;
      if (existingProd.variants.some((ev) => ev.sku.toLowerCase() === skuLower)) {
        return apiError(409, 'SKU_TAKEN', 'This SKU is already used.', {
          [`variants.${i}.sku`]: ['This SKU is already used.'],
        });
      }
    }
  }

  const now = new Date().toISOString();
  const { product, mediaList } = buildStorefrontProduct(
    id,
    input,
    meta?.position ?? 0,
    meta?.createdAt || now,
  );

  db.productMeta.set(id, {
    isActive: input.isActive,
    position: meta?.position ?? 0,
    createdAt: meta?.createdAt || now,
    updatedAt: now,
    images: mediaList,
  });

  // Remove old from wherever it was
  const activeIdx = db.products.findIndex((p) => p.id === id);
  if (activeIdx >= 0) db.products.splice(activeIdx, 1);
  const archivedIdx = db.archivedProducts.findIndex((p) => p.id === id);
  if (archivedIdx >= 0) db.archivedProducts.splice(archivedIdx, 1);

  if (input.isActive) {
    db.products.push(product);
  } else {
    db.archivedProducts.push(product);
  }

  return json(200, toAdminProduct(product, !input.isActive));
}

export function setStatus(req: MockRequest, id: string): MockResponse {
  const db = getDb();
  const all = getAllProducts();
  const match = all.find((x) => x.product.id === id);
  if (!match) {
    return apiError(404, 'NOT_FOUND', 'Product not found.');
  }

  const meta = db.productMeta.get(id);
  const current = toAdminProduct(match.product, match.isArchived);

  const body = req.body as { isActive?: boolean; expectedUpdatedAt?: string };
  if (typeof body?.isActive !== 'boolean') {
    return apiError(400, 'VALIDATION_FAILED', 'isActive must be a boolean.');
  }

  if (body.expectedUpdatedAt && meta?.updatedAt && body.expectedUpdatedAt !== meta.updatedAt) {
    return apiError(
      409,
      'STALE_WRITE',
      'Someone else changed this while you were editing. Review the latest version.',
      null,
      { current },
    );
  }

  const now = new Date().toISOString();
  if (meta) {
    meta.isActive = body.isActive;
    meta.updatedAt = now;
  }

  // Move product between products and archivedProducts
  const activeIdx = db.products.findIndex((p) => p.id === id);
  if (activeIdx >= 0) db.products.splice(activeIdx, 1);
  const archivedIdx = db.archivedProducts.findIndex((p) => p.id === id);
  if (archivedIdx >= 0) db.archivedProducts.splice(archivedIdx, 1);

  if (body.isActive) {
    db.products.push(match.product);
  } else {
    db.archivedProducts.push(match.product);
  }

  return json(200, toAdminProduct(match.product, !body.isActive));
}
