import { beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '@/lib/api/create-api';
import { isApiError } from '@/lib/api/errors';
import { ErrorEnvelopeSchema } from '@/lib/api/schemas';
import type { ApiRequest, ApiResponse, Transport } from '@/lib/api/types';
import { handleMockRequest } from '@/mocks/server/router';
import { resetMockDb } from '@/mocks/server/db';

const baseUrl = process.env.CONTRACT_BASE_URL;
console.log(`Checking contract against: ${baseUrl ?? 'built-in mock'}`);

const cookieJar: Record<string, string> = {};

function applySetCookie(headerValue: string) {
  const match = headerValue.split(';')[0]?.trim();
  if (match) {
    const [k, ...v] = match.split('=');
    const val = v.join('=').trim();
    if (!val || headerValue.includes('Max-Age=0')) {
      delete cookieJar[k.trim()];
    } else {
      cookieJar[k.trim()] = val;
    }
  }
}

const transport: Transport = async (req: ApiRequest): Promise<ApiResponse> => {
  if (baseUrl) {
    const cleanPath = req.path.startsWith('/') ? req.path : `/${req.path}`;
    const url = new URL(`${baseUrl.replace(/\/+$/, '')}${cleanPath}`);
    if (req.query) {
      for (const [k, v] of Object.entries(req.query)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
          v.forEach((item) => url.searchParams.append(k, String(item)));
        } else {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers: Record<string, string> = {};
    if (req.headers) {
      for (const [k, v] of Object.entries(req.headers)) {
        headers[k.toLowerCase()] = v;
      }
    }
    if (req.body !== undefined && !headers['content-type']) {
      headers['content-type'] = 'application/json';
    }

    const cookieHeader = Object.entries(cookieJar)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    if (cookieHeader) {
      headers['cookie'] = cookieHeader;
    }

    const res = await fetch(url.toString(), {
      method: req.method,
      headers,
      body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
    });

    const setCookieHeaders: string[] =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];

    for (const sc of setCookieHeaders) {
      applySetCookie(sc);
    }

    const text = await res.text();
    let body: unknown = undefined;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }

    const resHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      resHeaders[k.toLowerCase()] = v;
    });

    return {
      status: res.status,
      body,
      headers: resHeaders,
    };
  } else {
    const headers: Record<string, string> = {};
    if (req.headers) {
      for (const [k, v] of Object.entries(req.headers)) {
        headers[k.toLowerCase()] = v;
      }
    }
    if (req.body !== undefined && !headers['content-type']) {
      headers['content-type'] = 'application/json';
    }

    const query: Record<string, string | string[]> = {};
    if (req.query) {
      for (const [k, v] of Object.entries(req.query)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
          query[k] = v.map((item) => String(item));
        } else {
          query[k] = String(v);
        }
      }
    }

    const mockRes = await handleMockRequest({
      method: req.method,
      path: req.path,
      query,
      body: req.body,
      headers,
      cookies: { ...cookieJar },
    });

    if (mockRes.setCookies) {
      for (const sc of mockRes.setCookies) {
        applySetCookie(sc);
      }
    }

    return {
      status: mockRes.status,
      body: mockRes.body,
      headers: mockRes.headers,
    };
  }
};

const api = createApi(transport);
const isReadonly = process.env.CONTRACT_READONLY === '1';

describe('SF-34 API Contract Check', () => {
  beforeAll(() => {
    if (!baseUrl) {
      resetMockDb();
    }
  });

  // Read-only checks
  it('GET /store returns StoreConfig', async () => {
    const store = await api.store.get();
    expect(store.name).toBeDefined();
    expect(store.currency).toBe('BDT');
    expect(store.shippingMethods.length).toBeGreaterThan(0);
    expect(store.paymentMethods.length).toBeGreaterThan(0);
  });

  it('GET /content/home returns HomeContent', async () => {
    const home = await api.content.home();
    expect(home.hero.headline).toBeDefined();
    expect(home.featuredCategorySlugs.length).toBeGreaterThan(0);
    expect(home.editorial.headline).toBeDefined();
  });

  it('GET /categories returns CategoryList non-empty', async () => {
    const categories = await api.catalog.listCategories();
    expect(categories.length).toBeGreaterThan(0);
    expect(categories[0].slug).toBeDefined();
  });

  it('GET /products returns Paginated<ProductSummary> with facets', async () => {
    const list = await api.catalog.listProducts();
    expect(list.items.length).toBeGreaterThan(0);
    expect(list.facets.categories.length).toBeGreaterThan(0);
    expect(list.totalItems).toBeGreaterThan(0);
  });

  it('GET /products with sort=price-asc returns items in ascending price order', async () => {
    const asc = await api.catalog.listProducts({ sort: 'price-asc', pageSize: 5 });
    for (let i = 1; i < asc.items.length; i++) {
      expect(asc.items[i].price.amount).toBeGreaterThanOrEqual(asc.items[i - 1].price.amount);
    }
  });

  it('GET /products with pageSize=0 rejects with VALIDATION_FAILED', async () => {
    const rawRes = await transport({
      method: 'GET',
      path: '/products',
      query: { pageSize: '0' },
    });
    expect(rawRes.status).toBe(400);
    const parsed = ErrorEnvelopeSchema.parse(rawRes.body);
    expect(parsed.error.code).toBe('VALIDATION_FAILED');
  });

  it('GET /products/:slug and GET /products/:slug/related return Product and RelatedProducts', async () => {
    const list = await api.catalog.listProducts({ pageSize: 1 });
    const firstSlug = list.items[0].slug;

    const product = await api.catalog.getProduct(firstSlug);
    expect(product.slug).toBe(firstSlug);
    expect(product.variants.length).toBeGreaterThan(0);

    const related = await api.catalog.getRelated(firstSlug);
    expect(related).toBeDefined();
    expect(Array.isArray(related)).toBe(true);
  });

  it('GET /products/:slug for unknown slug rejects NOT_FOUND with status 404', async () => {
    await expect(api.catalog.getProduct('this-slug-does-not-exist-123')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('GET /search/suggest with 1 char returns empty arrays', async () => {
    const res = await api.catalog.suggest('a');
    expect(res.products).toHaveLength(0);
    expect(res.categories).toHaveLength(0);
  });

  it('GET /this-route-does-not-exist returns ErrorEnvelopeSchema and x-request-id header', async () => {
    const res = await transport({ method: 'GET', path: '/this-route-does-not-exist' });
    expect(res.status).toBe(404);
    expect(res.headers['x-request-id']).toBeDefined();
    const envelope = ErrorEnvelopeSchema.parse(res.body);
    expect(envelope.error.code).toBe('NOT_FOUND');
  });

  // Write checks
  describe.skipIf(isReadonly)('Write operations & Customer lifecycle', () => {
    let orderNumber = '';

    it('GET /cart returns initial empty cart shape', async () => {
      const cart = await api.cart.get();
      expect(cart.id).toBeDefined();
      expect(cart.lines).toHaveLength(0);
      expect(cart.itemCount).toBe(0);
    });

    it('POST /cart/items adds first in-stock variant with quantity 1', async () => {
      const list = await api.catalog.listProducts({ pageSize: 1 });
      const product = await api.catalog.getProduct(list.items[0].slug);
      const variant =
        product.variants.find((v) => v.stockStatus !== 'out_of_stock') ?? product.variants[0];

      const cart = await api.cart.addItem({ variantId: variant.id, quantity: 1 });
      expect(cart.itemCount).toBeGreaterThanOrEqual(1);
      expect(cart.lines.some((l) => l.variantId === variant.id)).toBe(true);
    });

    it('PATCH /cart/items/:id updates line quantity to 2', async () => {
      const initial = await api.cart.get();
      const line = initial.lines[0];
      expect(line).toBeDefined();

      const updated = await api.cart.updateLine(line.id, 2);
      const target = updated.lines.find((l) => l.id === line.id);
      expect(target?.quantity).toBe(2);
    });

    it('DELETE /cart/items/:id removes the line', async () => {
      const initial = await api.cart.get();
      const line = initial.lines[0];
      expect(line).toBeDefined();

      const updated = await api.cart.removeLine(line.id);
      expect(updated.lines.some((l) => l.id === line.id)).toBe(false);
    });

    it('registers user contract+<timestamp>@example.com and verifies auth.me()', async () => {
      const email = `contract+${Date.now()}@example.com`;
      const registered = await api.auth.register({
        email,
        password: 'contract-pass-123',
        firstName: 'Contract',
        lastName: 'Tester',
      });
      expect(registered.email).toBe(email);

      const me = await api.auth.me();
      expect(me.email).toBe(email);
    });

    it('adds item, quotes, places order idempotently, lists and gets order, then signs out', async () => {
      const list = await api.catalog.listProducts({ pageSize: 1 });
      const product = await api.catalog.getProduct(list.items[0].slug);
      const variant =
        product.variants.find((v) => v.stockStatus !== 'out_of_stock') ?? product.variants[0];

      await api.cart.addItem({ variantId: variant.id, quantity: 1 });

      const store = await api.store.get();
      const shippingMethodId = store.shippingMethods[0].id;
      const quote = await api.checkout.quote(shippingMethodId);
      expect(quote.total.amount).toBeGreaterThan(0);

      const attemptKey = crypto.randomUUID();
      const orderPayload = {
        email: 'contract+order@example.com',
        phone: '+8801712345678',
        shippingAddress: {
          firstName: 'Contract',
          lastName: 'Tester',
          line1: 'Road 1, Block A',
          line2: null,
          city: 'Dhaka',
          postalCode: '1212',
          countryCode: 'BD',
        },
        shippingMethodId,
        paymentMethodId: 'cod',
        expectedTotal: quote.total,
        note: 'Contract test order',
      };

      const placed1 = await api.checkout.placeOrder(orderPayload, attemptKey);
      expect(placed1.order.number).toBeDefined();
      orderNumber = placed1.order.number;

      // Repeat with same key -> same order number (idempotency)
      const placed2 = await api.checkout.placeOrder(orderPayload, attemptKey);
      expect(placed2.order.number).toBe(orderNumber);

      // Verify orders.get
      const fetchedOrder = await api.orders.get(orderNumber);
      expect(fetchedOrder.number).toBe(orderNumber);

      // Verify orders.list
      const orderList = await api.orders.list();
      expect(orderList.items.some((o) => o.number === orderNumber)).toBe(true);

      // Sign out
      await api.auth.signOut();
      await expect(api.auth.me()).rejects.toSatisfy((e: unknown) => {
        return isApiError(e) && e.status === 401;
      });
    });
  });
});
