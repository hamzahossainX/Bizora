// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import {
  AdminCustomerSchema,
  AdminOrderSchema,
  AdminSettingsSchema,
  MediaSchema,
} from '@/lib/admin/schemas';
import type { AdminHomeContent } from '@/lib/admin/types';
import { HomeContentSchema, ProductSchema, StoreConfigSchema } from '@/lib/api/schemas';

interface ErrorResponse {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string[]>;
    details?: {
      usage?: Array<{ kind: string; id: string }>;
    } & Record<string, unknown>;
  };
}
import { POST as routePost } from '@/app/api/store/[...path]/route';
import { imageSize } from '@/mocks/server/admin/image-size';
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
  files?: MockRequest['files'],
  fields?: Record<string, string>,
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
    files,
    fields,
  };

  const res = await handleMockRequest(req);
  if (res.setCookies) {
    jar.applySetCookies(res.setCookies);
  }
  return res;
}

describe('AD-03: Mock admin backend part 2', () => {
  let adminJar: CookieJar;
  let adminToken: string;

  beforeEach(async () => {
    resetMockDb();
    process.env.MOCK_LATENCY_MS = '0';
    adminJar = new CookieJar();
    await call(adminJar, 'POST', '/admin/auth/sign-in', undefined, {
      email: 'admin@aurelo.test',
      password: 'admin-pass-123',
    });
    adminToken = adminJar.cookies['aur_admin_session'];
  });

  afterEach(() => {
    delete process.env.MOCK_LATENCY_MS;
  });

  it('media upload, sizing, validation, binary serving, delete usage checks', async () => {
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const pngBytes = Uint8Array.from(Buffer.from(pngBase64, 'base64'));

    // Valid 1x1 PNG upload
    const uploadRes = await call(
      adminJar,
      'POST',
      '/admin/media',
      undefined,
      undefined,
      undefined,
      [
        {
          field: 'file',
          filename: 'test.png',
          contentType: 'image/png',
          bytes: pngBytes,
        },
      ],
      { alt: 'A single pixel' },
    );
    expect(uploadRes.status).toBe(201);
    const media = MediaSchema.parse(uploadRes.body);
    expect(media.width).toBe(1);
    expect(media.height).toBe(1);
    expect(media.url).toMatch(/^\/api\/store\/media\/med_/);

    // GET /media/<id> returns binary with image/png
    const mediaId = media.id;
    const binaryRes = await call(new CookieJar(), 'GET', `/media/${mediaId}`);
    expect(binaryRes.status).toBe(200);
    expect(binaryRes.binary?.contentType).toBe('image/png');

    // 6 MB fake JPEG -> 413
    const bigFile = new Uint8Array(6 * 1024 * 1024);
    const bigRes = await call(adminJar, 'POST', '/admin/media', undefined, undefined, undefined, [
      {
        field: 'file',
        filename: 'large.jpg',
        contentType: 'image/jpeg',
        bytes: bigFile,
      },
    ]);
    expect(bigRes.status).toBe(413);

    // text/plain -> 415
    const textRes = await call(adminJar, 'POST', '/admin/media', undefined, undefined, undefined, [
      {
        field: 'file',
        filename: 'doc.txt',
        contentType: 'text/plain',
        bytes: new Uint8Array([65, 66, 67]),
      },
    ]);
    expect(textRes.status).toBe(415);

    // No file -> 400 fields.file
    const noFileRes = await call(adminJar, 'POST', '/admin/media');
    expect(noFileRes.status).toBe(400);
    expect((noFileRes.body as ErrorResponse).error.fields?.file).toBeDefined();

    // Delete media in use by product -> 409 MEDIA_IN_USE
    const delUsedRes = await call(adminJar, 'DELETE', '/admin/media/med_0001');
    expect(delUsedRes.status).toBe(409);
    expect((delUsedRes.body as ErrorResponse).error.code).toBe('MEDIA_IN_USE');
    expect((delUsedRes.body as ErrorResponse).error.details?.usage?.[0].kind).toBe('product');

    // Delete unused upload -> 204
    const delUnusedRes = await call(adminJar, 'DELETE', `/admin/media/${mediaId}`);
    expect(delUnusedRes.status).toBe(204);
  });

  it('imageSize reads a minimal JPEG header (2x3)', () => {
    const jpgBytes = new Uint8Array([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x03, 0x00, 0x02, 0x01, 0x01, 0x11, 0x00,
    ]);
    expect(imageSize(jpgBytes, 'image/jpeg')).toEqual({ width: 2, height: 3 });
  });

  it('inventory: list, adjust quantity, storefront reflection, error atomicity', async () => {
    // stock=out_of_stock contains var_ember-teapot_ink
    const oosRes = await call(adminJar, 'GET', '/admin/inventory', { stock: 'out_of_stock' });
    expect(oosRes.status).toBe(200);
    const oosItems = (oosRes.body as { items: Array<{ variantId: string }> }).items;
    expect(oosItems.some((i) => i.variantId === 'var_ember-teapot_ink')).toBe(true);

    // Adjust it to 7
    const adjustRes = await call(adminJar, 'POST', '/admin/inventory/adjust', undefined, {
      changes: [{ variantId: 'var_ember-teapot_ink', availableQuantity: 7 }],
    });
    expect(adjustRes.status).toBe(200);

    // Storefront GET /products/ember-teapot -> stockStatus in_stock
    const storeRes = await call(new CookieJar(), 'GET', '/products/ember-teapot');
    expect(storeRes.status).toBe(200);
    const parsedStore = ProductSchema.parse(storeRes.body);
    expect(parsedStore.stockStatus).toBe('in_stock');

    // Adjust with one unknown ID -> 404 and other change NOT applied
    const badAdjustRes = await call(adminJar, 'POST', '/admin/inventory/adjust', undefined, {
      changes: [
        { variantId: 'var_ember-teapot_ink', availableQuantity: 20 },
        { variantId: 'var_non_existent', availableQuantity: 5 },
      ],
    });
    expect(badAdjustRes.status).toBe(404);
    expect((badAdjustRes.body as ErrorResponse).error.code).toBe('VARIANT_NOT_FOUND');

    // Verify var_ember-teapot_ink is still 7, not 20
    const checkRes = await call(adminJar, 'GET', '/admin/inventory', { q: 'ember-teapot' });
    const checkItems = (
      checkRes.body as { items: Array<{ variantId: string; availableQuantity: number }> }
    ).items;
    const inkVar = checkItems.find((i) => i.variantId === 'var_ember-teapot_ink');
    expect(inkVar?.availableQuantity).toBe(7);
  });

  it('orders: list, get, transitions, cancel restock', async () => {
    // list totalItems 39 (3 + 36)
    const listRes = await call(adminJar, 'GET', '/admin/orders');
    expect(listRes.status).toBe(200);
    expect((listRes.body as { totalItems: number }).totalItems).toBe(39);

    // q=AUR-100142 -> 1
    const qRes = await call(adminJar, 'GET', '/admin/orders', { q: 'AUR-100142' });
    expect(qRes.status).toBe(200);
    expect((qRes.body as { totalItems: number }).totalItems).toBe(1);

    // get AUR-100142 (processing)
    const getOrderRes = await call(adminJar, 'GET', '/admin/orders/AUR-100142');
    expect(getOrderRes.status).toBe(200);
    const order = AdminOrderSchema.parse(getOrderRes.body);
    expect(order.status).toBe('processing');

    // update to shipped
    const shipRes = await call(adminJar, 'PATCH', '/admin/orders/AUR-100142', undefined, {
      status: 'shipped',
      expectedUpdatedAt: order.updatedAt,
    });
    expect(shipRes.status).toBe(200);
    const shippedOrder = AdminOrderSchema.parse(shipRes.body);
    expect(shippedOrder.status).toBe('shipped');
    const lastEvent = shippedOrder.history[shippedOrder.history.length - 1];
    expect(lastEvent.type).toBe('status');
    expect(lastEvent.from).toBe('processing');
    expect(lastEvent.to).toBe('shipped');
    expect(lastEvent.by).toBe('Rahim Uddin');

    // shipped -> processing -> 409 INVALID_TRANSITION
    const badTransRes = await call(adminJar, 'PATCH', '/admin/orders/AUR-100142', undefined, {
      status: 'processing',
      expectedUpdatedAt: shippedOrder.updatedAt,
    });
    expect(badTransRes.status).toBe(409);
    expect((badTransRes.body as ErrorResponse).error.code).toBe('INVALID_TRANSITION');

    // Cancel AUR-090035 (pinned placed) -> variants restocked
    const pinnedRes = await call(adminJar, 'GET', '/admin/orders/AUR-090035');
    const pinnedOrder = AdminOrderSchema.parse(pinnedRes.body);
    expect(pinnedOrder.status).toBe('placed');

    // Get current stock of lines
    const line0 = pinnedOrder.lines[0];
    const db = getDb();
    let initialQty = 0;
    for (const p of db.products) {
      const v = p.variants.find((item) => item.sku === line0.sku);
      if (v) {
        initialQty = v.availableQuantity;
        break;
      }
    }

    const cancelRes = await call(adminJar, 'PATCH', '/admin/orders/AUR-090035', undefined, {
      status: 'cancelled',
      expectedUpdatedAt: pinnedOrder.updatedAt,
    });
    expect(cancelRes.status).toBe(200);
    expect((cancelRes.body as { status: string }).status).toBe('cancelled');

    let afterQty = 0;
    for (const p of db.products) {
      const v = p.variants.find((item) => item.sku === line0.sku);
      if (v) {
        afterQty = v.availableQuantity;
        break;
      }
    }
    expect(afterQty).toBe(initialQty + line0.quantity);
  });

  it('customers: totalItems 13, customer detail has orders and no password', async () => {
    const listRes = await call(adminJar, 'GET', '/admin/customers');
    expect(listRes.status).toBe(200);
    expect((listRes.body as { totalItems: number }).totalItems).toBe(13);

    const detailRes = await call(adminJar, 'GET', '/admin/customers/cus_d01');
    expect(detailRes.status).toBe(200);
    const customer = AdminCustomerSchema.parse(detailRes.body);
    expect(customer.orders).toBeDefined();
    expect('password' in (detailRes.body as Record<string, unknown>)).toBe(false);
  });

  it('content: update hero headline reflects in storefront', async () => {
    const getRes = await call(adminJar, 'GET', '/admin/content/home');
    expect(getRes.status).toBe(200);
    const home = getRes.body as AdminHomeContent;

    const updateRes = await call(adminJar, 'PATCH', '/admin/content/home', undefined, {
      hero: {
        eyebrow: home.hero.eyebrow,
        headline: 'New Artisanal Ceramics',
        subheadline: home.hero.subheadline,
        imageMediaId: home.hero.image.mediaId,
        imageAlt: home.hero.image.alt,
        cta: home.hero.cta,
      },
      featuredCategorySlugs: home.featuredCategorySlugs,
      editorial: {
        eyebrow: home.editorial.eyebrow,
        headline: home.editorial.headline,
        body: home.editorial.body,
        imageMediaId: home.editorial.image.mediaId,
        imageAlt: home.editorial.image.alt,
        cta: home.editorial.cta,
      },
      values: home.values,
      expectedUpdatedAt: home.updatedAt,
    });
    expect(updateRes.status).toBe(200);

    const storeHomeRes = await call(new CookieJar(), 'GET', '/content/home');
    expect(storeHomeRes.status).toBe(200);
    const storeHome = HomeContentSchema.parse(storeHomeRes.body);
    expect(storeHome.hero.headline).toBe('New Artisanal Ceramics');
  });

  it('settings: payment methods, shipping methods, last enabled guards', async () => {
    // Disable bkash -> 200
    const bkashRes = await call(
      adminJar,
      'PATCH',
      '/admin/settings/payment-methods/bkash',
      undefined,
      {
        enabled: false,
      },
    );
    expect(bkashRes.status).toBe(200);

    // Disable cod (last enabled) -> 409 LAST_PAYMENT_METHOD
    const codRes = await call(adminJar, 'PATCH', '/admin/settings/payment-methods/cod', undefined, {
      enabled: false,
    });
    expect(codRes.status).toBe(409);
    expect((codRes.body as ErrorResponse).error.code).toBe('LAST_PAYMENT_METHOD');

    // Deactivate express shipping method -> 200
    const settings = AdminSettingsSchema.parse(bkashRes.body);
    const expressMethod = settings.shippingMethods.find((m) => m.id === 'express')!;
    const deactRes = await call(
      adminJar,
      'PATCH',
      '/admin/settings/shipping-methods/express',
      undefined,
      {
        label: expressMethod.label,
        description: expressMethod.description,
        price: expressMethod.price,
        freeOverThreshold: expressMethod.freeOverThreshold,
        estimatedDays: expressMethod.estimatedDays,
        isActive: false,
      },
    );
    expect(deactRes.status).toBe(200);

    // Storefront GET /store has 1 shipping method
    const storeRes = await call(new CookieJar(), 'GET', '/store');
    expect(storeRes.status).toBe(200);
    const storeConfig = StoreConfigSchema.parse(storeRes.body);
    expect(storeConfig.shippingMethods.length).toBe(1);

    // Deleting the last active (standard) -> 409 LAST_SHIPPING_METHOD
    const delStdRes = await call(adminJar, 'DELETE', '/admin/settings/shipping-methods/standard');
    expect(delStdRes.status).toBe(409);
    expect((delStdRes.body as ErrorResponse).error.code).toBe('LAST_SHIPPING_METHOD');
  });

  it('newsletter: storefront subscription reflects in admin newsletter list with createdAt', async () => {
    const subRes = await call(new CookieJar(), 'POST', '/newsletter', undefined, {
      email: 'newuser@example.test',
    });
    expect(subRes.status).toBe(202);

    const listRes = await call(adminJar, 'GET', '/admin/newsletter', { q: 'newuser@example.test' });
    expect(listRes.status).toBe(200);
    const items = (listRes.body as { items: Array<{ email: string; createdAt: string }> }).items;
    expect(items.length).toBe(1);
    expect(items[0].email).toBe('newuser@example.test');
    expect(items[0].createdAt).toBeDefined();
  });

  it('route handler multipart POST to /api/store/admin/media returns 201', async () => {
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const pngBytes = Uint8Array.from(Buffer.from(pngBase64, 'base64'));

    const form = new FormData();
    const file = new File([pngBytes], 'pixel.png', { type: 'image/png' });
    form.append('file', file);
    form.append('alt', 'Pixel from route test');

    const req = new NextRequest('http://localhost/api/store/admin/media', {
      method: 'POST',
      body: form,
      headers: {
        cookie: `aur_admin_session=${adminToken}`,
      },
    });

    const routeRes = await routePost(req, {
      params: Promise.resolve({ path: ['admin', 'media'] }),
    });
    expect(routeRes.status).toBe(201);
    const body = await routeRes.json();
    expect(body.id).toMatch(/^med_/);
    expect(body.width).toBe(1);
    expect(body.height).toBe(1);
  });
});
