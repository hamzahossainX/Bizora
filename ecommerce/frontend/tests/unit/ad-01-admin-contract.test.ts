import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api/errors';
import type { ApiRequest, ApiResponse } from '@/lib/api/types';
import { createAdminApi } from '@/lib/admin/create-admin-api';
import { toAdminMessage } from '@/lib/admin/errors';
import { formatBytes, formatDateTime, formatRelative } from '@/lib/admin/format';
import {
  AdminMetaSchema,
  AdminProductListItemSchema,
  AdminSettingsSchema,
  DashboardSchema,
  MediaSchema,
  ProductInputSchema,
} from '@/lib/admin/schemas';
import type { ProductInput, Uploader } from '@/lib/admin/types';

describe('AD-01: Admin API contract in code', () => {
  it('parses every JSON example from A3 with its schema', () => {
    const adminMetaJson = {
      maxUploadBytes: 5242880,
      allowedImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maxImagesPerProduct: 12,
      badges: ['new', 'sale', 'bestseller'],
      orderStatusTransitions: {
        placed: ['processing', 'cancelled'],
        processing: ['shipped', 'cancelled'],
        shipped: ['delivered'],
        delivered: [],
        cancelled: [],
      },
      paymentStatusTransitions: {
        pending: ['paid'],
        paid: ['refunded'],
        refunded: [],
      },
    };
    expect(AdminMetaSchema.parse(adminMetaJson)).toEqual(adminMetaJson);

    const mediaJson = {
      id: 'med_0001',
      url: '/mock/products/ondo-stoneware-mug-1.jpg',
      alt: 'Ondo Stoneware Mug in Sand, front view',
      width: 1600,
      height: 2000,
      contentType: 'image/jpeg',
      sizeBytes: 184233,
      filename: 'ondo-stoneware-mug-1.jpg',
      createdAt: '2026-06-01T09:00:00Z',
      usage: [{ kind: 'product', id: 'prod_001', label: 'Ondo Stoneware Mug' }],
    };
    expect(MediaSchema.parse(mediaJson)).toEqual(mediaJson);

    const productListItemJson = {
      id: 'prod_001',
      slug: 'ondo-stoneware-mug',
      name: 'Ondo Stoneware Mug',
      subtitle: 'Hand-thrown, 350 ml',
      category: { id: 'cat_ceramics', slug: 'ceramics', name: 'Ceramics' },
      price: { amount: 145000, currency: 'BDT' },
      compareAtPrice: null,
      image: {
        mediaId: 'med_0001',
        url: '/mock/products/ondo-stoneware-mug-1.jpg',
        alt: 'Ondo Stoneware Mug',
        width: 1600,
        height: 2000,
      },
      badges: ['bestseller'],
      isActive: true,
      stockStatus: 'in_stock',
      totalStock: 75,
      variantCount: 3,
      updatedAt: '2026-06-01T09:00:00Z',
    };
    expect(AdminProductListItemSchema.parse(productListItemJson)).toEqual(productListItemJson);

    const adminSettingsJson = {
      store: {
        name: 'Aurelo',
        tagline: 'Objects for slow living',
        supportEmail: 'help@aurelo.test',
        currency: 'BDT',
        locale: 'en-BD',
        taxRateBps: 500,
        taxLabel: 'VAT',
        maxQuantityPerLine: 10,
        freeShippingThreshold: { amount: 500000, currency: 'BDT' },
      },
      shippingMethods: [
        {
          id: 'standard',
          label: 'Standard delivery',
          description: '3–5 working days',
          price: { amount: 8000, currency: 'BDT' },
          freeOverThreshold: true,
          estimatedDays: { min: 3, max: 5 },
          isActive: true,
          position: 0,
        },
      ],
      paymentMethods: [
        {
          id: 'cod',
          label: 'Cash on delivery',
          description: 'Pay when your order arrives.',
          enabled: true,
          position: 0,
        },
      ],
      countries: [{ code: 'BD', name: 'Bangladesh' }],
      updatedAt: '2026-11-27T10:00:00Z',
    };
    expect(AdminSettingsSchema.parse(adminSettingsJson)).toEqual(adminSettingsJson);

    const dashboardJson = {
      range: '30d',
      from: '2026-10-29',
      to: '2026-11-27',
      revenue: { amount: 0, currency: 'BDT' },
      orderCount: 0,
      averageOrderValue: { amount: 0, currency: 'BDT' },
      newCustomers: 0,
      lowStockCount: 0,
      outOfStockCount: 0,
      series: [{ date: '2026-10-29', revenue: { amount: 0, currency: 'BDT' }, orders: 0 }],
      topProducts: [
        {
          productId: 'prod_001',
          slug: 'ondo-stoneware-mug',
          name: 'Ondo Stoneware Mug',
          image: null,
          unitsSold: 0,
          revenue: { amount: 0, currency: 'BDT' },
        },
      ],
      recentOrders: [],
      lowStock: [],
    };
    expect(DashboardSchema.parse(dashboardJson)).toEqual(dashboardJson);
  });

  it('ProductInputSchema validation rules', () => {
    const baseValidInput: ProductInput = {
      name: 'Sample Mug',
      slug: 'sample-mug',
      subtitle: 'A nice mug',
      categoryId: 'cat_ceramics',
      description: ['Handmade mug.'],
      details: [{ label: 'Capacity', value: '350ml' }],
      badges: ['new'],
      isActive: true,
      options: [
        {
          name: 'Color',
          values: [
            { label: 'Sand', swatch: '#e0d8c3' },
            { label: 'Ink', swatch: '#2b2b2b' },
          ],
        },
        {
          name: 'Size',
          values: [{ label: 'Small' }, { label: 'Large' }],
        },
      ],
      variants: [
        {
          id: null,
          sku: 'AUR-001-SND-SM',
          options: { Color: 'Sand', Size: 'Small' },
          price: { amount: 120000, currency: 'BDT' },
          compareAtPrice: { amount: 150000, currency: 'BDT' },
          availableQuantity: 10,
        },
        {
          id: null,
          sku: 'AUR-001-SND-LG',
          options: { Color: 'Sand', Size: 'Large' },
          price: { amount: 140000, currency: 'BDT' },
          compareAtPrice: null,
          availableQuantity: 5,
        },
      ],
      images: [{ mediaId: 'med_0001', alt: 'Front view' }],
    };

    // Valid 2-option input passes
    expect(ProductInputSchema.safeParse(baseValidInput).success).toBe(true);

    // Valid 0-option input with options: {} passes
    const zeroOptionInput: ProductInput = {
      ...baseValidInput,
      options: [],
      variants: [
        {
          id: null,
          sku: 'AUR-001-DEF',
          options: {},
          price: { amount: 120000, currency: 'BDT' },
          compareAtPrice: null,
          availableQuantity: 10,
        },
      ],
    };
    expect(ProductInputSchema.safeParse(zeroOptionInput).success).toBe(true);

    // Rejects 4 options
    const fourOptions = {
      ...baseValidInput,
      options: [
        { name: 'O1', values: [{ label: 'V1' }] },
        { name: 'O2', values: [{ label: 'V2' }] },
        { name: 'O3', values: [{ label: 'V3' }] },
        { name: 'O4', values: [{ label: 'V4' }] },
      ],
    };
    expect(ProductInputSchema.safeParse(fourOptions).success).toBe(false);

    // Rejects a variant missing an option value
    const missingOptionValue = {
      ...baseValidInput,
      variants: [
        {
          ...baseValidInput.variants[0],
          options: { Color: 'Sand' }, // missing Size
        },
      ],
    };
    expect(ProductInputSchema.safeParse(missingOptionValue).success).toBe(false);

    // Rejects duplicate combinations
    const duplicateCombos = {
      ...baseValidInput,
      variants: [
        baseValidInput.variants[0],
        {
          ...baseValidInput.variants[0],
          sku: 'AUR-001-DIFFERENT-SKU',
        },
      ],
    };
    expect(ProductInputSchema.safeParse(duplicateCombos).success).toBe(false);

    // Rejects compare-at <= price
    const compareAtLess = {
      ...baseValidInput,
      variants: [
        {
          ...baseValidInput.variants[0],
          compareAtPrice: { amount: 100000, currency: 'BDT' }, // price is 120000
        },
      ],
    };
    expect(ProductInputSchema.safeParse(compareAtLess).success).toBe(false);

    const compareAtEqual = {
      ...baseValidInput,
      variants: [
        {
          ...baseValidInput.variants[0],
          compareAtPrice: { amount: 120000, currency: 'BDT' }, // price is 120000
        },
      ],
    };
    expect(ProductInputSchema.safeParse(compareAtEqual).success).toBe(false);

    // Rejects duplicate SKUs
    const duplicateSkus = {
      ...baseValidInput,
      variants: [
        baseValidInput.variants[0],
        {
          ...baseValidInput.variants[1],
          sku: baseValidInput.variants[0].sku, // same SKU
        },
      ],
    };
    expect(ProductInputSchema.safeParse(duplicateSkus).success).toBe(false);

    // Rejects 0 variants
    const zeroVariants = {
      ...baseValidInput,
      variants: [],
    };
    expect(ProductInputSchema.safeParse(zeroVariants).success).toBe(false);
  });

  it('format helpers: formatBytes, formatDateTime, formatRelative', () => {
    expect(formatBytes(184233)).toBe('180 KB');
    expect(formatBytes(5242880)).toBe('5 MB');
    expect(formatBytes(1536)).toBe('1.5 KB');

    expect(formatDateTime('2026-11-27T04:00:00Z')).toBe('27 Nov 2026, 10:00');

    const fixedNow = new Date('2026-11-27T12:00:00Z');
    const fiveMinAgo = new Date(fixedNow.getTime() - 5 * 60 * 1000).toISOString();
    const twoDaysAgo = new Date(fixedNow.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();
    expect(formatRelative(fiveMinAgo, fixedNow)).toBe('5 min ago');
    expect(formatRelative(twoDaysAgo, fixedNow)).toBe('2 days ago');
  });

  it('toAdminMessage maps admin error codes and falls back to storefront', () => {
    const fileTooLargeErr = new ApiError(413, 'FILE_TOO_LARGE', 'x', null, {
      maxUploadBytes: 5242880,
    });
    expect(toAdminMessage(fileTooLargeErr)).toBe('This file is larger than 5 MB.');

    const staleWriteErr = new ApiError(409, 'STALE_WRITE', 'x');
    expect(toAdminMessage(staleWriteErr)).toBe(
      'Someone else changed this while you were editing. Review the latest version.',
    );

    const storefrontNetworkErr = new ApiError(0, 'NETWORK_ERROR', 'Network error');
    expect(toAdminMessage(storefrontNetworkErr)).toBe(
      'You seem to be offline. Check your connection and try again.',
    );
  });

  it('createAdminApi with recording fake transport', async () => {
    const recordedRequests: ApiRequest[] = [];
    const mockTransport = async (req: ApiRequest): Promise<ApiResponse> => {
      recordedRequests.push(req);
      if (req.method === 'PATCH' && req.path === '/admin/products/prod_001') {
        return {
          status: 200,
          headers: {},
          body: {
            id: 'prod_001',
            slug: 'sample-mug',
            name: 'Sample Mug',
            subtitle: 'A nice mug',
            categoryId: 'cat_ceramics',
            defaultVariantId: 'var_001',
            description: [],
            details: [],
            badges: [],
            isActive: true,
            position: 1,
            options: [],
            variants: [
              {
                id: 'var_001',
                sku: 'AUR-001',
                title: 'Default',
                options: {},
                price: { amount: 10000, currency: 'BDT' },
                compareAtPrice: null,
                availableQuantity: 5,
                stockStatus: 'in_stock',
              },
            ],
            images: [],
            price: { amount: 10000, currency: 'BDT' },
            compareAtPrice: null,
            stockStatus: 'in_stock',
            storefrontUrl: '/products/sample-mug',
            createdAt: '2026-06-01T09:00:00Z',
            updatedAt: '2026-11-27T10:00:00Z',
          },
        };
      }
      if (req.method === 'GET' && req.path === '/admin/orders/AUR-100101') {
        return {
          status: 200,
          headers: {},
          body: {
            id: 'ord_001',
            number: 'AUR-100101',
            status: 'placed',
            paymentStatus: 'pending',
            placedAt: '2026-11-27T10:00:00Z',
            email: 'customer@example.com',
            phone: '01711000000',
            shippingAddress: {
              firstName: 'Rahim',
              lastName: 'Uddin',
              line1: '123 Gulshan Ave',
              line2: null,
              city: 'Dhaka',
              postalCode: '1212',
              countryCode: 'BD',
            },
            shippingMethod: {
              id: 'standard',
              label: 'Standard delivery',
              price: { amount: 8000, currency: 'BDT' },
            },
            paymentMethod: { id: 'cod', label: 'Cash on delivery' },
            lines: [],
            subtotal: { amount: 10000, currency: 'BDT' },
            shipping: { amount: 8000, currency: 'BDT' },
            tax: { amount: 500, currency: 'BDT' },
            total: { amount: 18500, currency: 'BDT' },
            note: null,
            customerId: null,
            staffNote: null,
            history: [],
            updatedAt: '2026-11-27T10:00:00Z',
          },
        };
      }
      if (req.path === '/admin/forbidden') {
        return {
          status: 403,
          headers: {},
          body: {
            error: {
              code: 'FORBIDDEN',
              message: 'You have view-only access.',
              fields: null,
              details: null,
              requestId: 'req_1',
            },
          },
        };
      }
      if (req.path === '/admin/bad-body') {
        return {
          status: 200,
          headers: {},
          body: { invalid: true },
        };
      }
      return { status: 404, headers: {}, body: {} };
    };

    const dummyUploader: Uploader = async () => ({ status: 200, headers: {}, body: {} });
    const api = createAdminApi(mockTransport, dummyUploader);

    // products.update sends PATCH with expectedUpdatedAt in body
    const testInput: ProductInput = {
      name: 'Sample Mug',
      slug: 'sample-mug',
      subtitle: 'A nice mug',
      categoryId: 'cat_ceramics',
      description: [],
      details: [],
      badges: [],
      isActive: true,
      options: [],
      variants: [
        {
          id: 'var_001',
          sku: 'AUR-001',
          options: {},
          price: { amount: 10000, currency: 'BDT' },
          compareAtPrice: null,
          availableQuantity: 5,
        },
      ],
      images: [],
    };
    await api.products.update('prod_001', testInput, 'T');
    expect(recordedRequests[0]).toEqual({
      method: 'PATCH',
      path: '/admin/products/prod_001',
      body: { ...testInput, expectedUpdatedAt: 'T' },
    });

    // orders.get sends GET
    await api.orders.get('AUR-100101');
    expect(recordedRequests[1]).toEqual({
      method: 'GET',
      path: '/admin/orders/AUR-100101',
    });

    // 403 envelope rejects with code FORBIDDEN
    const apiWithForbidden = createAdminApi(async () => {
      return {
        status: 403,
        headers: {},
        body: {
          error: {
            code: 'FORBIDDEN',
            message: 'You have view-only access.',
            fields: null,
            details: null,
            requestId: 'req_1',
          },
        },
      };
    }, dummyUploader);

    await expect(apiWithForbidden.categories.remove('cat_ceramics')).rejects.toMatchObject({
      name: 'ApiError',
      status: 403,
      code: 'FORBIDDEN',
    });

    // 200 with bad body rejects CONTRACT_MISMATCH
    const apiWithBadBody = createAdminApi(async () => {
      return {
        status: 200,
        headers: {},
        body: { invalid: 'schema' },
      };
    }, dummyUploader);

    await expect(apiWithBadBody.categories.list()).rejects.toMatchObject({
      name: 'ApiError',
      status: 502,
      code: 'CONTRACT_MISMATCH',
    });
  });

  it('media.upload with fake uploader builds FormData and calls uploader', async () => {
    let recordedPath = '';
    let recordedForm: FormData | null = null;

    const mockUploader: Uploader = async (path, form) => {
      recordedPath = path;
      recordedForm = form;
      return {
        status: 201,
        headers: {},
        body: {
          id: 'med_0001',
          url: '/api/store/media/med_0001',
          alt: 'Alt',
          width: 100,
          height: 100,
          contentType: 'image/jpeg',
          sizeBytes: 10,
          filename: 'a.jpg',
          createdAt: '2026-06-01T09:00:00Z',
          usage: [],
        },
      };
    };

    const dummyTransport = async () => ({ status: 200, headers: {}, body: {} });
    const api = createAdminApi(dummyTransport, mockUploader);

    const testFile = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const uploaded = await api.media.upload(testFile, 'Alt');

    expect(recordedPath).toBe('/admin/media');
    expect(recordedForm).not.toBeNull();
    expect(recordedForm!.get('file')).toBe(testFile);
    expect(recordedForm!.get('alt')).toBe('Alt');
    expect(uploaded.id).toBe('med_0001');
  });
});
