import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createAdminApi } from '@/lib/admin/create-admin-api';
import { ErrorEnvelopeSchema } from '@/lib/api/schemas';
import type { ApiRequest, ApiResponse, Transport } from '@/lib/api/types';
import type { Uploader } from '@/lib/admin/types';
import { handleMockRequest } from '@/mocks/server/router';
import { resetMockDb } from '@/mocks/server/db';
import type { MockRequest } from '@/mocks/server/http';

const baseUrl = process.env.CONTRACT_BASE_URL;
const isReadonly = process.env.CONTRACT_READONLY === '1';

const adminEmail = process.env.ADMIN_CONTRACT_EMAIL || 'admin@aurelo.test';
const adminPassword = process.env.ADMIN_CONTRACT_PASSWORD || 'admin-pass-123';

const viewerEmail =
  process.env.ADMIN_CONTRACT_VIEWER_EMAIL || (!baseUrl ? 'viewer@aurelo.test' : undefined);
const viewerPassword =
  process.env.ADMIN_CONTRACT_VIEWER_PASSWORD || (!baseUrl ? 'viewer-pass-123' : undefined);

function createCookieJarTransport() {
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

  const uploader: Uploader = async (pathStr, form): Promise<ApiResponse> => {
    if (baseUrl) {
      const cleanPath = pathStr.startsWith('/') ? pathStr : `/${pathStr}`;
      const url = new URL(`${baseUrl.replace(/\/+$/, '')}${cleanPath}`);
      const headers: Record<string, string> = {};
      const cookieHeader = Object.entries(cookieJar)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
      if (cookieHeader) {
        headers['cookie'] = cookieHeader;
      }

      const res = await fetch(url.toString(), {
        method: 'POST',
        headers,
        body: form,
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
      const files: MockRequest['files'] = [];
      const fields: Record<string, string> = {};

      for (const [key, value] of form.entries()) {
        if (typeof value === 'object' && value && 'arrayBuffer' in value) {
          const file = value as File;
          const ab = await file.arrayBuffer();
          files.push({
            field: key,
            filename: file.name || 'upload.png',
            contentType: file.type || 'image/png',
            bytes: new Uint8Array(ab),
          });
        } else {
          fields[key] = String(value);
        }
      }

      const mockRes = await handleMockRequest({
        method: 'POST',
        path: pathStr,
        cookies: { ...cookieJar },
        files,
        fields,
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

  return { transport, uploader };
}

describe.skipIf(!process.env.ADMIN_CONTRACT)('AD-23 Live Admin API Contract Check', () => {
  const { transport, uploader } = createCookieJarTransport();
  const api = createAdminApi(transport, uploader);

  beforeAll(() => {
    if (!baseUrl) {
      resetMockDb();
    }
  });

  it('POST /admin/auth/sign-in', async () => {
    const staff = await api.auth.signIn({ email: adminEmail, password: adminPassword });
    expect(staff.email).toBe(adminEmail);
    expect(staff.role).toBe('admin');
  });

  it('GET /admin/auth/me', async () => {
    const staff = await api.auth.me();
    expect(staff.email).toBe(adminEmail);
    expect(staff.role).toBe('admin');
  });

  it('GET /admin/meta', async () => {
    const meta = await api.meta.get();
    expect(meta.allowedImageTypes).toBeDefined();
    expect(meta.orderStatusTransitions).toBeDefined();
    expect(meta.paymentStatusTransitions).toBeDefined();
  });

  it('GET /admin/dashboard', async () => {
    for (const range of ['30d', '7d', '90d'] as const) {
      const dash = await api.dashboard.get(range);
      expect(dash.range).toBe(range);
      expect(dash.revenue).toBeDefined();
      expect(dash.series.length).toBeGreaterThan(0);
    }
  });

  it('GET /admin/products', async () => {
    const sorts = ['updated-desc', 'name-asc', 'price-asc', 'price-desc', 'stock-asc'] as const;
    for (const s of sorts) {
      const res = await api.products.list({ sort: s, pageSize: 5 });
      expect(res.items).toBeDefined();
      expect(res.page).toBe(1);
    }
  });

  it('GET /admin/products/:id', async () => {
    const product = await api.products.get('prod_001');
    expect(product.id).toBe('prod_001');
    expect(product.name).toBeDefined();
    expect(product.variants.length).toBeGreaterThan(0);
  });

  it('POST & PATCH /admin/products (create, update, stale write, archive)', async () => {
    if (isReadonly) return;

    const categories = await api.categories.list();
    const categoryId = categories[0]?.id || 'ceramics';

    const timestamp = Date.now();
    const slug = `contract-${timestamp}`;

    // 1. Create product
    const created = await api.products.create({
      name: `Contract Product ${timestamp}`,
      slug,
      subtitle: 'Contract testing',
      description: ['Test product for contract suite'],
      categoryId,
      details: [{ label: 'Material', value: 'Clay' }],
      badges: [],
      isActive: true,
      options: [],
      variants: [
        {
          sku: `AUR-CON-${timestamp.toString().slice(-4)}`,
          options: {},
          price: { amount: 1250, currency: 'BDT' },
          compareAtPrice: null,
          availableQuantity: 5,
        },
      ],
      images: [],
    });

    expect(created.id).toBeDefined();
    expect(created.slug).toBe(slug);

    // 2. Update product
    const updated = await api.products.update(
      created.id,
      {
        name: `Contract Product ${timestamp} Updated`,
        slug: created.slug,
        subtitle: 'Updated subtitle',
        description: created.description,
        categoryId: created.categoryId,
        details: created.details,
        badges: created.badges,
        isActive: created.isActive,
        options: [],
        variants: created.variants.map((v) => ({
          id: v.id,
          sku: v.sku,
          options: v.options,
          price: v.price,
          compareAtPrice: v.compareAtPrice,
          availableQuantity: v.availableQuantity,
        })),
        images: [],
      },
      created.updatedAt,
    );

    expect(updated.name).toContain('Updated');

    // 3. Stale update gives STALE_WRITE
    await expect(
      api.products.update(
        created.id,
        {
          name: `Contract Product ${timestamp} Stale`,
          slug: created.slug,
          subtitle: created.subtitle,
          description: created.description,
          categoryId: created.categoryId,
          details: created.details,
          badges: created.badges,
          isActive: created.isActive,
          options: [],
          variants: created.variants.map((v) => ({
            id: v.id,
            sku: v.sku,
            options: v.options,
            price: v.price,
            compareAtPrice: v.compareAtPrice,
            availableQuantity: v.availableQuantity,
          })),
          images: [],
        },
        '2020-01-01T00:00:00.000Z',
      ),
    ).rejects.toMatchObject({ code: 'STALE_WRITE' });

    // 4. Archive (setStatus false)
    const archived = await api.products.setStatus(created.id, false, updated.updatedAt);
    expect(archived.isActive).toBe(false);
  });

  it('GET /admin/categories', async () => {
    const categories = await api.categories.list();
    expect(categories.length).toBeGreaterThan(0);
    expect(categories[0].slug).toBeDefined();
  });

  it('GET /admin/inventory & PATCH /admin/inventory/adjust', async () => {
    const inv = await api.inventory.list({ pageSize: 5 });
    expect(inv.items.length).toBeGreaterThan(0);

    if (isReadonly) return;

    const targetVariant = inv.items[0];
    const newQty = targetVariant.availableQuantity + 2;

    const res = await api.inventory.adjust([
      { variantId: targetVariant.variantId, availableQuantity: newQty },
    ]);
    expect(res.some((u) => u.variantId === targetVariant.variantId)).toBe(true);

    // Revert adjustment
    await api.inventory.adjust([
      { variantId: targetVariant.variantId, availableQuantity: targetVariant.availableQuantity },
    ]);
  });

  it('GET /admin/media & upload, update alt, delete', async () => {
    const list = await api.media.list({ pageSize: 5 });
    expect(list.items).toBeDefined();

    if (isReadonly) return;

    const fixturePath = path.resolve(process.cwd(), 'tests/e2e/fixtures/pixel.png');
    const buffer = fs.readFileSync(fixturePath);
    const file = new File([buffer], `contract-${Date.now()}.png`, { type: 'image/png' });

    // Upload
    const uploaded = await api.media.upload(file, 'Contract Alt');
    expect(uploaded.id).toBeDefined();

    // Update alt
    const updatedMedia = await api.media.update(uploaded.id, 'New Contract Alt');
    expect(updatedMedia.alt).toBe('New Contract Alt');

    // Delete
    await api.media.remove(uploaded.id);
  });

  it('GET /admin/orders & GET /admin/orders/:number', async () => {
    const orders = await api.orders.list({ pageSize: 5 });
    expect(orders.items.length).toBeGreaterThan(0);

    const firstOrder = await api.orders.get(orders.items[0].number);
    expect(firstOrder.number).toBe(orders.items[0].number);
    expect(firstOrder.lines.length).toBeGreaterThan(0);
  });

  it('GET /admin/customers & GET /admin/customers/:id', async () => {
    const customers = await api.customers.list({ pageSize: 5 });
    expect(customers.items.length).toBeGreaterThan(0);

    const firstCust = await api.customers.get(customers.items[0].id);
    expect(firstCust.id).toBe(customers.items[0].id);
    expect(firstCust.firstName).toBeDefined();
  });

  it('GET /admin/content/home', async () => {
    const home = await api.content.getHome();
    expect(home.hero.headline).toBeDefined();
    expect(home.featuredCategorySlugs.length).toBeGreaterThan(0);
  });

  it('GET /admin/settings', async () => {
    const settings = await api.settings.get();
    expect(settings.store.name).toBeDefined();
    expect(settings.shippingMethods.length).toBeGreaterThan(0);
    expect(settings.paymentMethods.length).toBeGreaterThan(0);
  });

  it('GET /admin/newsletter', async () => {
    const newsletter = await api.newsletter.list({ pageSize: 5 });
    expect(newsletter.items).toBeDefined();
    expect(newsletter.totalItems).toBeGreaterThan(0);
  });

  it('Viewer write gives FORBIDDEN', async () => {
    if (!viewerEmail || !viewerPassword) return;

    const viewerSession = createCookieJarTransport();
    const viewerApi = createAdminApi(viewerSession.transport, viewerSession.uploader);

    await viewerApi.auth.signIn({ email: viewerEmail, password: viewerPassword });

    await expect(
      viewerApi.categories.create({
        name: 'Forbidden Cat',
        slug: 'forbidden-cat',
        description: 'Forbidden',
        imageMediaId: null,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('Unknown /admin/nope gives ErrorEnvelope', async () => {
    const res = await transport({
      method: 'GET',
      path: '/admin/nope',
    });

    expect(res.status).toBe(404);
    const parsed = ErrorEnvelopeSchema.safeParse(res.body);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.error.code).toBe('NOT_FOUND');
    }
  });
});
