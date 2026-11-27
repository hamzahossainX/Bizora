import { CategoryInputSchema } from '@/lib/admin/schemas';
import type { AdminCategory } from '@/lib/admin/types';
import type { Category } from '@/lib/api/types';
import { getDb } from '../db';
import { apiError, json, type MockRequest, type MockResponse, noContent, zodFields } from '../http';

function toAdminCategory(cat: Category, position: number): AdminCategory {
  const db = getDb();
  const meta = db.categoryMeta.get(cat.id);

  const allProducts = [...db.products, ...db.archivedProducts];
  const productCount = allProducts.filter(
    (p) => ('id' in p.category && p.category.id === cat.id) || p.category.slug === cat.slug,
  ).length;

  let image = null;
  if (meta?.imageMediaId) {
    const m = db.media.find((x) => x.id === meta.imageMediaId);
    if (m) {
      image = {
        mediaId: m.id,
        url: m.url,
        alt: m.alt,
        width: m.width,
        height: m.height,
      };
    }
  } else if (cat.image) {
    image = {
      mediaId: 'med_0001',
      url: cat.image.url,
      alt: cat.image.alt,
      width: cat.image.width,
      height: cat.image.height,
    };
  }

  return {
    id: cat.id,
    slug: cat.slug,
    name: cat.name,
    description: cat.description || '',
    image,
    productCount,
    position,
    createdAt: meta?.createdAt || '2026-06-01T09:00:00Z',
    updatedAt: meta?.updatedAt || '2026-06-01T09:00:00Z',
  };
}

export function listCategories(): MockResponse {
  const db = getDb();
  const items: AdminCategory[] = [];
  for (let i = 0; i < db.categories.items.length; i++) {
    items.push(toAdminCategory(db.categories.items[i], i));
  }
  return json(200, { items });
}

export function createCategory(req: MockRequest): MockResponse {
  const db = getDb();
  const parseResult = CategoryInputSchema.safeParse(req.body);
  if (!parseResult.success) {
    return apiError(400, 'VALIDATION_FAILED', 'Validation failed.', zodFields(parseResult.error));
  }
  const input = parseResult.data;

  if (db.categories.items.some((c) => c.slug === input.slug)) {
    return apiError(409, 'SLUG_TAKEN', 'This URL slug is already used.', {
      slug: ['This URL slug is already used.'],
    });
  }

  const id = `cat_${input.slug.replace(/[^a-z0-9_-]/g, '')}`;
  const now = new Date().toISOString();
  const position = db.categories.items.length;

  let storefrontImage = null;
  if (input.imageMediaId) {
    const m = db.media.find((x) => x.id === input.imageMediaId);
    if (m) {
      storefrontImage = {
        url: m.url,
        alt: m.alt,
        width: m.width,
        height: m.height,
      };
    }
  }

  const newCat: Category = {
    id,
    slug: input.slug,
    name: input.name,
    description: input.description,
    image: storefrontImage,
    productCount: 0,
  };

  db.categories.items.push(newCat);
  db.categoryMeta.set(id, {
    position,
    createdAt: now,
    updatedAt: now,
    imageMediaId: input.imageMediaId || null,
  });

  return json(201, toAdminCategory(newCat, position));
}

export function updateCategory(req: MockRequest, id: string): MockResponse {
  const db = getDb();
  const index = db.categories.items.findIndex((c) => c.id === id);
  if (index < 0) {
    return apiError(404, 'NOT_FOUND', 'Category not found.');
  }

  const cat = db.categories.items[index];
  const meta = db.categoryMeta.get(id);
  const current = toAdminCategory(cat, index);

  const parseResult = CategoryInputSchema.safeParse(req.body);
  if (!parseResult.success) {
    return apiError(400, 'VALIDATION_FAILED', 'Validation failed.', zodFields(parseResult.error));
  }
  const input = parseResult.data;

  if (input.expectedUpdatedAt && meta?.updatedAt && input.expectedUpdatedAt !== meta.updatedAt) {
    return apiError(
      409,
      'STALE_WRITE',
      'Someone else changed this while you were editing. Review the latest version.',
      null,
      { current },
    );
  }

  if (db.categories.items.some((c) => c.slug === input.slug && c.id !== id)) {
    return apiError(409, 'SLUG_TAKEN', 'This URL slug is already used.', {
      slug: ['This URL slug is already used.'],
    });
  }

  const now = new Date().toISOString();
  let storefrontImage = cat.image;
  if (input.imageMediaId) {
    const m = db.media.find((x) => x.id === input.imageMediaId);
    if (m) {
      storefrontImage = {
        url: m.url,
        alt: m.alt,
        width: m.width,
        height: m.height,
      };
    }
  } else if (input.imageMediaId === null) {
    storefrontImage = null;
  }

  cat.slug = input.slug;
  cat.name = input.name;
  cat.description = input.description;
  cat.image = storefrontImage;

  if (meta) {
    meta.updatedAt = now;
    meta.imageMediaId = input.imageMediaId || null;
  } else {
    db.categoryMeta.set(id, {
      position: index,
      createdAt: now,
      updatedAt: now,
      imageMediaId: input.imageMediaId || null,
    });
  }

  return json(200, toAdminCategory(cat, index));
}

export function reorderCategories(req: MockRequest): MockResponse {
  const db = getDb();
  const body = req.body as { ids?: string[] };
  if (!body?.ids || !Array.isArray(body.ids)) {
    return apiError(400, 'VALIDATION_FAILED', 'ids must be an array.');
  }

  const currentIds = new Set(db.categories.items.map((c) => c.id));
  if (
    body.ids.length !== db.categories.items.length ||
    body.ids.some((id) => !currentIds.has(id))
  ) {
    return apiError(400, 'VALIDATION_FAILED', 'All category ids must be provided.');
  }

  const newOrder: Category[] = [];
  for (let i = 0; i < body.ids.length; i++) {
    const id = body.ids[i];
    const cat = db.categories.items.find((c) => c.id === id)!;
    newOrder.push(cat);
    const meta = db.categoryMeta.get(id);
    if (meta) {
      meta.position = i;
    }
  }

  db.categories.items = newOrder;

  const items = newOrder.map((cat, i) => toAdminCategory(cat, i));
  return json(200, { items });
}

export function removeCategory(id: string): MockResponse {
  const db = getDb();
  const index = db.categories.items.findIndex((c) => c.id === id);
  if (index < 0) {
    return apiError(404, 'NOT_FOUND', 'Category not found.');
  }

  const cat = db.categories.items[index];
  const allProducts = [...db.products, ...db.archivedProducts];
  const productCount = allProducts.filter(
    (p) => ('id' in p.category && p.category.id === id) || p.category.slug === cat.slug,
  ).length;

  if (productCount > 0) {
    return apiError(
      409,
      'CATEGORY_NOT_EMPTY',
      `Move or archive its ${productCount} products first.`,
      null,
      { productCount },
    );
  }

  db.categories.items.splice(index, 1);
  db.categoryMeta.delete(id);
  return noContent();
}
