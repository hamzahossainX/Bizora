import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AdminCategoryListSchema,
  AdminCategorySchema,
  AdminMetaSchema,
  AdminProductListSchema,
  AdminProductSchema,
  DashboardSchema,
  StaffEnvelopeSchema,
} from '@/lib/admin/schemas';
import type { ProductInput } from '@/lib/admin/types';
import { CategoryListSchema, ProductSchema } from '@/lib/api/schemas';

interface ErrorResponse {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string[]>;
    details?: {
      current?: { id: string };
      productCount?: number;
    } & Record<string, unknown>;
  };
}
import { mulberry32 } from '@/mocks/server/admin/seed';
import { getDb, resetMockDb } from '@/mocks/server/db';
import type { MockRequest, MockResponse } from '@/mocks/server/http';
import { handleMockRequest } from '@/mocks/server/router';

class CookieJar {
  cookies: Record<string, string> = {};

  applySetCookies(setCookies: string[]) {
    for (const sc of setCookies) {
      const [cookiePart] = sc.split(';');
      const [name, ...valParts] = cookiePart.split('=');
      const value = valParts.join('=');
      if (sc.includes('Max-Age=0')) {
        delete this.cookies[name.trim()];
      } else {
        this.cookies[name.trim()] = value.trim();
      }
    }
  }

  getCookieHeader(): Record<string, string> {
    return { ...this.cookies };
  }
}

async function call(
  jar: CookieJar,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  query?: Record<string, string | string[] | undefined>,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<MockResponse> {
  const allHeaders: Record<string, string> = {
    ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...headers,
  };

  const req: MockRequest = {
    method,
    path,
    query,
    body,
    headers: allHeaders,
    cookies: jar.getCookieHeader(),
  };

  const res = await handleMockRequest(req);
  if (res.setCookies) {
    jar.applySetCookies(res.setCookies);
  }
  return res;
}

describe('AD-02: Mock admin backend part 1', () => {
  beforeEach(() => {
    resetMockDb();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('auth flow: unauthenticated rejected, sign in admin, get me', async () => {
    const jar = new CookieJar();
    // GET /admin/products without session -> 401
    const unauthRes = await call(jar, 'GET', '/admin/products');
    expect(unauthRes.status).toBe(401);
    expect((unauthRes.body as ErrorResponse).error.code).toBe('UNAUTHENTICATED');

    // Sign in as admin
    const signInRes = await call(jar, 'POST', '/admin/auth/sign-in', undefined, {
      email: 'admin@aurelo.test',
      password: 'admin-pass-123',
    });
    expect(signInRes.status).toBe(200);
    const parsedSignIn = StaffEnvelopeSchema.parse(signInRes.body);
    expect(parsedSignIn.staff.role).toBe('admin');
    expect(parsedSignIn.staff.email).toBe('admin@aurelo.test');

    // GET /admin/auth/me -> admin
    const meRes = await call(jar, 'GET', '/admin/auth/me');
    expect(meRes.status).toBe(200);
    const parsedMe = StaffEnvelopeSchema.parse(meRes.body);
    expect(parsedMe.staff.role).toBe('admin');
  });

  it('products list: filtering, counts, sorting and search', async () => {
    const jar = new CookieJar();
    await call(jar, 'POST', '/admin/auth/sign-in', undefined, {
      email: 'admin@aurelo.test',
      password: 'admin-pass-123',
    });

    // totalItems 24
    const listRes = await call(jar, 'GET', '/admin/products');
    expect(listRes.status).toBe(200);
    const parsedList = AdminProductListSchema.parse(listRes.body);
    expect(parsedList.totalItems).toBe(24);

    // status=active -> 24
    const activeRes = await call(jar, 'GET', '/admin/products', { status: 'active' });
    expect(activeRes.status).toBe(200);
    const parsedActive = AdminProductListSchema.parse(activeRes.body);
    expect(parsedActive.totalItems).toBe(24);

    // q=lamp contains arc-table-lamp
    const lampRes = await call(jar, 'GET', '/admin/products', { q: 'lamp' });
    expect(lampRes.status).toBe(200);
    const parsedLamp = AdminProductListSchema.parse(lampRes.body);
    expect(parsedLamp.items.some((item) => item.slug === 'arc-table-lamp')).toBe(true);

    // sort=price-desc first dusk-floor-lamp
    const sortRes = await call(jar, 'GET', '/admin/products', { sort: 'price-desc' });
    expect(sortRes.status).toBe(200);
    const parsedSort = AdminProductListSchema.parse(sortRes.body);
    expect(parsedSort.items[0].slug).toBe('dusk-floor-lamp');
  });

  it('product create, storefront visibility, duplicate slug check', async () => {
    const jar = new CookieJar();
    await call(jar, 'POST', '/admin/auth/sign-in', undefined, {
      email: 'admin@aurelo.test',
      password: 'admin-pass-123',
    });

    const newProdInput: ProductInput = {
      name: 'Modern Teapot',
      slug: 'modern-teapot',
      subtitle: 'A modern teapot',
      categoryId: 'cat_ceramics',
      description: ['A crafted teapot.'],
      details: [{ label: 'Capacity', value: '500ml' }],
      badges: ['new'],
      isActive: true,
      options: [
        {
          name: 'Color',
          values: [{ label: 'Black', swatch: '#000000' }],
        },
      ],
      variants: [
        {
          id: null,
          sku: 'AUR-NEW-BLK',
          options: { Color: 'Black' },
          price: { amount: 125000, currency: 'BDT' },
          compareAtPrice: null,
          availableQuantity: 15,
        },
      ],
      images: [{ mediaId: 'med_0001', alt: 'Black Teapot' }],
    };

    const createRes = await call(jar, 'POST', '/admin/products', undefined, newProdInput);
    expect(createRes.status).toBe(201);
    const parsedCreated = AdminProductSchema.parse(createRes.body);
    expect(parsedCreated.id).toBe('prod_025');
    expect(parsedCreated.slug).toBe('modern-teapot');

    // storefront GET /products/<slug> -> 200 (visible in shop)
    const storeRes = await call(new CookieJar(), 'GET', '/products/modern-teapot');
    expect(storeRes.status).toBe(200);
    const parsedStore = ProductSchema.parse(storeRes.body);
    expect(parsedStore.id).toBe('prod_025');

    // Duplicate slug -> 409 SLUG_TAKEN
    const dupRes = await call(jar, 'POST', '/admin/products', undefined, newProdInput);
    expect(dupRes.status).toBe(409);
    expect((dupRes.body as ErrorResponse).error.code).toBe('SLUG_TAKEN');
    expect((dupRes.body as ErrorResponse).error.fields?.slug).toBeDefined();
  });

  it('product update with expectedUpdatedAt, STALE_WRITE check', async () => {
    const jar = new CookieJar();
    await call(jar, 'POST', '/admin/auth/sign-in', undefined, {
      email: 'admin@aurelo.test',
      password: 'admin-pass-123',
    });

    const getRes = await call(jar, 'GET', '/admin/products/prod_001');
    expect(getRes.status).toBe(200);
    const currentProd = AdminProductSchema.parse(getRes.body);

    const updateInput: ProductInput = {
      name: currentProd.name,
      slug: currentProd.slug,
      subtitle: 'Updated subtitle',
      categoryId: currentProd.categoryId,
      description: currentProd.description,
      details: currentProd.details,
      badges: currentProd.badges,
      isActive: currentProd.isActive,
      options: currentProd.options.map((o) => ({
        name: o.name,
        values: o.values.map((v) => ({ label: v.label, swatch: v.swatch })),
      })),
      variants: currentProd.variants.map((v) => ({
        id: v.id,
        sku: v.sku,
        options: v.options,
        price: v.price,
        compareAtPrice: v.compareAtPrice,
        availableQuantity: v.availableQuantity,
      })),
      images: currentProd.images.map((img) => ({ mediaId: img.mediaId, alt: img.alt })),
      expectedUpdatedAt: 'WRONG_TIMESTAMP',
    };

    // Stale write
    const staleRes = await call(jar, 'PATCH', '/admin/products/prod_001', undefined, updateInput);
    expect(staleRes.status).toBe(409);
    expect((staleRes.body as ErrorResponse).error.code).toBe('STALE_WRITE');
    expect((staleRes.body as ErrorResponse).error.details?.current?.id).toBe('prod_001');

    // Successful update with correct expectedUpdatedAt
    updateInput.expectedUpdatedAt = currentProd.updatedAt;
    const okRes = await call(jar, 'PATCH', '/admin/products/prod_001', undefined, updateInput);
    expect(okRes.status).toBe(200);
    const parsedUpdated = AdminProductSchema.parse(okRes.body);
    expect(parsedUpdated.subtitle).toBe('Updated subtitle');
    expect(parsedUpdated.updatedAt).not.toBe(currentProd.updatedAt);
  });

  it('product status toggle and archiving', async () => {
    const jar = new CookieJar();
    await call(jar, 'POST', '/admin/auth/sign-in', undefined, {
      email: 'admin@aurelo.test',
      password: 'admin-pass-123',
    });

    const statusRes = await call(jar, 'PATCH', '/admin/products/prod_001/status', undefined, {
      isActive: false,
    });
    expect(statusRes.status).toBe(200);
    const parsed = AdminProductSchema.parse(statusRes.body);
    expect(parsed.isActive).toBe(false);

    // Storefront GET /products/ondo-stoneware-mug -> 404
    const storeRes = await call(new CookieJar(), 'GET', '/products/ondo-stoneware-mug');
    expect(storeRes.status).toBe(404);

    // GET /admin/products?status=archived lists it
    const archivedListRes = await call(jar, 'GET', '/admin/products', { status: 'archived' });
    expect(archivedListRes.status).toBe(200);
    const parsedArchived = AdminProductListSchema.parse(archivedListRes.body);
    expect(parsedArchived.items.some((i) => i.id === 'prod_001')).toBe(true);
  });

  it('viewer role permissions: GET works, POST rejected with 403 FORBIDDEN', async () => {
    const jar = new CookieJar();
    const signInRes = await call(jar, 'POST', '/admin/auth/sign-in', undefined, {
      email: 'viewer@aurelo.test',
      password: 'viewer-pass-123',
    });
    expect(signInRes.status).toBe(200);
    expect(StaffEnvelopeSchema.parse(signInRes.body).staff.role).toBe('viewer');

    // GET works
    const getRes = await call(jar, 'GET', '/admin/products');
    expect(getRes.status).toBe(200);

    // POST /admin/products -> 403 FORBIDDEN
    const postRes = await call(jar, 'POST', '/admin/products', undefined, {
      name: 'Viewer Product',
      slug: 'viewer-product',
      categoryId: 'cat_ceramics',
      options: [],
      variants: [
        {
          id: null,
          sku: 'AUR-VIEWER',
          options: {},
          price: { amount: 10000, currency: 'BDT' },
          availableQuantity: 1,
        },
      ],
      images: [],
    });
    expect(postRes.status).toBe(403);
    expect((postRes.body as ErrorResponse).error.code).toBe('FORBIDDEN');
  });

  it('categories: create, reorder, and delete non-empty check', async () => {
    const jar = new CookieJar();
    await call(jar, 'POST', '/admin/auth/sign-in', undefined, {
      email: 'admin@aurelo.test',
      password: 'admin-pass-123',
    });

    // Create category -> 201
    const createRes = await call(jar, 'POST', '/admin/categories', undefined, {
      name: 'Textiles',
      slug: 'textiles',
      description: 'Handwoven textiles',
      imageMediaId: null,
    });
    expect(createRes.status).toBe(201);
    const parsedCreated = AdminCategorySchema.parse(createRes.body);
    expect(parsedCreated.slug).toBe('textiles');

    // Reorder with all ids reversed
    const listRes = await call(jar, 'GET', '/admin/categories');
    const categoriesList = AdminCategoryListSchema.parse(listRes.body).items;
    const reversedIds = categoriesList.map((c) => c.id).reverse();

    const reorderRes = await call(jar, 'POST', '/admin/categories/reorder', undefined, {
      ids: reversedIds,
    });
    expect(reorderRes.status).toBe(200);

    // Storefront GET /categories in new order
    const storeCategoriesRes = await call(new CookieJar(), 'GET', '/categories');
    expect(storeCategoriesRes.status).toBe(200);
    const storeParsed = CategoryListSchema.parse(storeCategoriesRes.body);
    expect(storeParsed.items[0].id).toBe(reversedIds[0]);

    // Delete cat_ceramics -> 409 CATEGORY_NOT_EMPTY
    const delRes = await call(jar, 'DELETE', '/admin/categories/cat_ceramics');
    expect(delRes.status).toBe(409);
    expect((delRes.body as ErrorResponse).error.code).toBe('CATEGORY_NOT_EMPTY');
    expect((delRes.body as ErrorResponse).error.details?.productCount).toBe(5);
  });

  it('dashboard with fixed time: series length, orderCount calculation', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-27T06:00:00Z'));
    resetMockDb();

    const jar = new CookieJar();
    await call(jar, 'POST', '/admin/auth/sign-in', undefined, {
      email: 'admin@aurelo.test',
      password: 'admin-pass-123',
    });

    const dashRes = await call(jar, 'GET', '/admin/dashboard', { range: '7d' });
    expect(dashRes.status).toBe(200);
    const dash = DashboardSchema.parse(dashRes.body);

    expect(dash.series.length).toBe(7);
    expect(dash.to).toBe('2026-11-27');

    const dhakaFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' });
    const allDbOrders = [...getDb().orders, ...getDb().demoOrders];
    const expectedOrderCount = allDbOrders.filter((o) => {
      if (o.status === 'cancelled') return false;
      const orderDate = dhakaFormatter.format(new Date(o.placedAt));
      return orderDate >= dash.from && orderDate <= dash.to;
    }).length;

    expect(dash.orderCount).toBe(expectedOrderCount);
  });

  it('mulberry32 determinism: two generators give same value, two resetMockDb give same demo orders', () => {
    const gen1 = mulberry32(42);
    const gen2 = mulberry32(42);
    expect(gen1()).toBe(gen2());
    expect(gen1()).toBe(gen2());

    resetMockDb();
    const orders1 = getDb().demoOrders.map((o) => ({ number: o.number, total: o.total.amount }));
    resetMockDb();
    const orders2 = getDb().demoOrders.map((o) => ({ number: o.number, total: o.total.amount }));
    expect(orders1).toEqual(orders2);
  });

  it('GET /admin/meta parses with AdminMetaSchema', async () => {
    const jar = new CookieJar();
    await call(jar, 'POST', '/admin/auth/sign-in', undefined, {
      email: 'admin@aurelo.test',
      password: 'admin-pass-123',
    });

    const metaRes = await call(jar, 'GET', '/admin/meta');
    expect(metaRes.status).toBe(200);
    expect(() => AdminMetaSchema.parse(metaRes.body)).not.toThrow();
  });
});
