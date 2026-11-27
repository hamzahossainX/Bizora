import type { z } from 'zod';
import { ApiError } from '@/lib/api/errors';
import type { Transport } from '@/lib/api/types';
import { throwFromResponse } from './errors';
import {
  AdminCategoryListSchema,
  AdminCategorySchema,
  AdminCustomerListSchema,
  AdminCustomerSchema,
  AdminHomeContentSchema,
  AdminMetaSchema,
  AdminOrderListSchema,
  AdminOrderSchema,
  AdminProductListSchema,
  AdminProductSchema,
  AdminSettingsSchema,
  DashboardSchema,
  InventoryAdjustResultSchema,
  InventoryListSchema,
  MediaListSchema,
  MediaSchema,
  NewsletterListSchema,
  StaffEnvelopeSchema,
} from './schemas';
import type {
  AdminCategory,
  AdminCustomer,
  AdminCustomerList,
  AdminCustomerListQuery,
  AdminHomeContent,
  AdminMeta,
  AdminOrder,
  AdminOrderList,
  AdminOrderListQuery,
  AdminProduct,
  AdminProductList,
  AdminProductListQuery,
  AdminSettings,
  CategoryInput,
  Dashboard,
  HomeContentInput,
  InventoryList,
  InventoryQuery,
  InventoryRow,
  Media,
  MediaList,
  MediaQuery,
  NewsletterList,
  NewsletterQuery,
  ProductInput,
  ShippingMethodInput,
  StaffUser,
  StoreSettingsInput,
  Uploader,
} from './types';

function parseResponse<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const pathStr =
      firstIssue?.path && firstIssue.path.length > 0 ? firstIssue.path.join('.') : 'root';
    const msg = firstIssue ? firstIssue.message : 'Validation failed';
    throw new ApiError(502, 'CONTRACT_MISMATCH', `${pathStr}: ${msg}`);
  }
  return parsed.data;
}

function serializeQuery(
  query: Record<string, unknown> | undefined,
): Record<string, string | string[] | undefined> | undefined {
  if (!query) return undefined;
  const result: Record<string, string | string[] | undefined> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) {
      if (Array.isArray(value)) {
        result[key] = value.map(String);
      } else {
        result[key] = String(value);
      }
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function createAdminApi(transport: Transport, uploader: Uploader) {
  return {
    auth: {
      async signIn(credentials: { email: string; password: string }): Promise<StaffUser> {
        const res = await transport({
          method: 'POST',
          path: '/admin/auth/sign-in',
          body: credentials,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(StaffEnvelopeSchema, res.body).staff;
      },
      async signOut(): Promise<void> {
        const res = await transport({
          method: 'POST',
          path: '/admin/auth/sign-out',
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
      },
      async me(): Promise<StaffUser> {
        const res = await transport({
          method: 'GET',
          path: '/admin/auth/me',
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(StaffEnvelopeSchema, res.body).staff;
      },
    },

    meta: {
      async get(): Promise<AdminMeta> {
        const res = await transport({
          method: 'GET',
          path: '/admin/meta',
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminMetaSchema, res.body);
      },
    },

    dashboard: {
      async get(range?: '7d' | '30d' | '90d'): Promise<Dashboard> {
        const res = await transport({
          method: 'GET',
          path: '/admin/dashboard',
          query: range ? { range } : undefined,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(DashboardSchema, res.body);
      },
    },

    products: {
      async list(q?: AdminProductListQuery): Promise<AdminProductList> {
        const res = await transport({
          method: 'GET',
          path: '/admin/products',
          query: serializeQuery(q as Record<string, unknown>),
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminProductListSchema, res.body);
      },
      async get(id: string): Promise<AdminProduct> {
        const res = await transport({
          method: 'GET',
          path: `/admin/products/${encodeURIComponent(id)}`,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminProductSchema, res.body);
      },
      async create(input: ProductInput): Promise<AdminProduct> {
        const res = await transport({
          method: 'POST',
          path: '/admin/products',
          body: input,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminProductSchema, res.body);
      },
      async update(
        id: string,
        input: ProductInput,
        expectedUpdatedAt: string,
      ): Promise<AdminProduct> {
        const res = await transport({
          method: 'PATCH',
          path: `/admin/products/${encodeURIComponent(id)}`,
          body: { ...input, expectedUpdatedAt },
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminProductSchema, res.body);
      },
      async setStatus(
        id: string,
        isActive: boolean,
        expectedUpdatedAt: string,
      ): Promise<AdminProduct> {
        const res = await transport({
          method: 'PATCH',
          path: `/admin/products/${encodeURIComponent(id)}/status`,
          body: { isActive, expectedUpdatedAt },
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminProductSchema, res.body);
      },
    },

    categories: {
      async list(): Promise<AdminCategory[]> {
        const res = await transport({
          method: 'GET',
          path: '/admin/categories',
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminCategoryListSchema, res.body).items;
      },
      async create(input: CategoryInput): Promise<AdminCategory> {
        const res = await transport({
          method: 'POST',
          path: '/admin/categories',
          body: input,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminCategorySchema, res.body);
      },
      async update(
        id: string,
        input: CategoryInput,
        expectedUpdatedAt: string,
      ): Promise<AdminCategory> {
        const res = await transport({
          method: 'PATCH',
          path: `/admin/categories/${encodeURIComponent(id)}`,
          body: { ...input, expectedUpdatedAt },
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminCategorySchema, res.body);
      },
      async reorder(ids: string[]): Promise<AdminCategory[]> {
        const res = await transport({
          method: 'POST',
          path: '/admin/categories/reorder',
          body: { ids },
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminCategoryListSchema, res.body).items;
      },
      async remove(id: string): Promise<void> {
        const res = await transport({
          method: 'DELETE',
          path: `/admin/categories/${encodeURIComponent(id)}`,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
      },
    },

    inventory: {
      async list(q?: InventoryQuery): Promise<InventoryList> {
        const res = await transport({
          method: 'GET',
          path: '/admin/inventory',
          query: serializeQuery(q as Record<string, unknown>),
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(InventoryListSchema, res.body);
      },
      async adjust(
        changes: { variantId: string; availableQuantity: number }[],
      ): Promise<InventoryRow[]> {
        const res = await transport({
          method: 'POST',
          path: '/admin/inventory/adjust',
          body: { changes },
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(InventoryAdjustResultSchema, res.body).items;
      },
    },

    media: {
      async list(q?: MediaQuery): Promise<MediaList> {
        const res = await transport({
          method: 'GET',
          path: '/admin/media',
          query: serializeQuery(q as Record<string, unknown>),
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(MediaListSchema, res.body);
      },
      async upload(
        file: File,
        alt?: string,
        onProgress?: (fraction: number) => void,
      ): Promise<Media> {
        const form = new FormData();
        form.append('file', file);
        if (alt !== undefined) {
          form.append('alt', alt);
        }
        const res = await uploader('/admin/media', form, onProgress);
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(MediaSchema, res.body);
      },
      async update(id: string, alt: string): Promise<Media> {
        const res = await transport({
          method: 'PATCH',
          path: `/admin/media/${encodeURIComponent(id)}`,
          body: { alt },
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(MediaSchema, res.body);
      },
      async remove(id: string): Promise<void> {
        const res = await transport({
          method: 'DELETE',
          path: `/admin/media/${encodeURIComponent(id)}`,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
      },
    },

    orders: {
      async list(q?: AdminOrderListQuery): Promise<AdminOrderList> {
        const res = await transport({
          method: 'GET',
          path: '/admin/orders',
          query: serializeQuery(q as Record<string, unknown>),
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminOrderListSchema, res.body);
      },
      async get(number: string): Promise<AdminOrder> {
        const res = await transport({
          method: 'GET',
          path: `/admin/orders/${encodeURIComponent(number)}`,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminOrderSchema, res.body);
      },
      async update(
        number: string,
        input: {
          status?: string;
          paymentStatus?: string;
          staffNote?: string | null;
        },
        expectedUpdatedAt: string,
      ): Promise<AdminOrder> {
        const res = await transport({
          method: 'PATCH',
          path: `/admin/orders/${encodeURIComponent(number)}`,
          body: { ...input, expectedUpdatedAt },
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminOrderSchema, res.body);
      },
    },

    customers: {
      async list(q?: AdminCustomerListQuery): Promise<AdminCustomerList> {
        const res = await transport({
          method: 'GET',
          path: '/admin/customers',
          query: serializeQuery(q as Record<string, unknown>),
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminCustomerListSchema, res.body);
      },
      async get(id: string): Promise<AdminCustomer> {
        const res = await transport({
          method: 'GET',
          path: `/admin/customers/${encodeURIComponent(id)}`,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminCustomerSchema, res.body);
      },
    },

    content: {
      async getHome(): Promise<AdminHomeContent> {
        const res = await transport({
          method: 'GET',
          path: '/admin/content/home',
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminHomeContentSchema, res.body);
      },
      async updateHome(input: HomeContentInput): Promise<AdminHomeContent> {
        const res = await transport({
          method: 'PATCH',
          path: '/admin/content/home',
          body: input,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminHomeContentSchema, res.body);
      },
    },

    settings: {
      async get(): Promise<AdminSettings> {
        const res = await transport({
          method: 'GET',
          path: '/admin/settings',
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminSettingsSchema, res.body);
      },
      async updateStore(input: StoreSettingsInput): Promise<AdminSettings> {
        const res = await transport({
          method: 'PATCH',
          path: '/admin/settings/store',
          body: input,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminSettingsSchema, res.body);
      },
      async createShippingMethod(
        input: ShippingMethodInput & { id: string },
      ): Promise<AdminSettings> {
        const res = await transport({
          method: 'POST',
          path: '/admin/settings/shipping-methods',
          body: input,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminSettingsSchema, res.body);
      },
      async updateShippingMethod(
        id: string,
        input: ShippingMethodInput,
      ): Promise<AdminSettings> {
        const res = await transport({
          method: 'PATCH',
          path: `/admin/settings/shipping-methods/${encodeURIComponent(id)}`,
          body: input,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminSettingsSchema, res.body);
      },
      async deleteShippingMethod(id: string): Promise<AdminSettings> {
        const res = await transport({
          method: 'DELETE',
          path: `/admin/settings/shipping-methods/${encodeURIComponent(id)}`,
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminSettingsSchema, res.body);
      },
      async setPaymentEnabled(id: string, enabled: boolean): Promise<AdminSettings> {
        const res = await transport({
          method: 'PATCH',
          path: `/admin/settings/payment-methods/${encodeURIComponent(id)}`,
          body: { enabled },
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(AdminSettingsSchema, res.body);
      },
    },

    newsletter: {
      async list(q?: NewsletterQuery): Promise<NewsletterList> {
        const res = await transport({
          method: 'GET',
          path: '/admin/newsletter',
          query: serializeQuery(q as Record<string, unknown>),
        });
        if (res.status < 200 || res.status >= 300) throwFromResponse(res.status, res.body);
        return parseResponse(NewsletterListSchema, res.body);
      },
    },
  };
}

export type AdminApi = ReturnType<typeof createAdminApi>;
