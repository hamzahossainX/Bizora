import type { z } from 'zod';
import type { ApiResponse } from '@/lib/api/types';
import type {
  AdminCategoryListSchema,
  AdminCategorySchema,
  AdminCustomerListSchema,
  AdminCustomerListItemSchema,
  AdminCustomerSchema,
  AdminErrorCodeSchema,
  AdminHomeContentSchema,
  AdminMetaSchema,
  AdminOrderListSchema,
  AdminOrderListItemSchema,
  AdminOrderSchema,
  AdminProductListSchema,
  AdminProductListItemSchema,
  AdminProductSchema,
  AdminSettingsSchema,
  AdminVariantSchema,
  CategoryInputSchema,
  DashboardSchema,
  HomeContentInputSchema,
  ImageRefSchema,
  InventoryAdjustResultSchema,
  InventoryAdjustSchema,
  InventoryListSchema,
  InventoryRowSchema,
  MediaListSchema,
  MediaSchema,
  MediaUsageSchema,
  NewsletterListSchema,
  NewsletterSubscriberSchema,
  OptionInputSchema,
  OrderEventSchema,
  OrderUpdateSchema,
  ProductInputSchema,
  ShippingMethodInputSchema,
  StaffEnvelopeSchema,
  StaffUserSchema,
  StoreSettingsInputSchema,
  VariantInputSchema,
} from './schemas';

export type StaffUser = z.infer<typeof StaffUserSchema>;
export type StaffEnvelope = z.infer<typeof StaffEnvelopeSchema>;
export type AdminMeta = z.infer<typeof AdminMetaSchema>;
export type ImageRef = z.infer<typeof ImageRefSchema>;
export type MediaUsage = z.infer<typeof MediaUsageSchema>;
export type Media = z.infer<typeof MediaSchema>;
export type MediaList = z.infer<typeof MediaListSchema>;
export type AdminCategory = z.infer<typeof AdminCategorySchema>;
export type AdminCategoryList = z.infer<typeof AdminCategoryListSchema>;
export type CategoryInput = z.infer<typeof CategoryInputSchema>;
export type AdminVariant = z.infer<typeof AdminVariantSchema>;
export type AdminProductListItem = z.infer<typeof AdminProductListItemSchema>;
export type AdminProductList = z.infer<typeof AdminProductListSchema>;
export type AdminProduct = z.infer<typeof AdminProductSchema>;
export type OptionInput = z.infer<typeof OptionInputSchema>;
export type VariantInput = z.infer<typeof VariantInputSchema>;
export type ProductInput = z.infer<typeof ProductInputSchema>;
export type InventoryRow = z.infer<typeof InventoryRowSchema>;
export type InventoryList = z.infer<typeof InventoryListSchema>;
export type InventoryAdjust = z.infer<typeof InventoryAdjustSchema>;
export type InventoryAdjustResult = z.infer<typeof InventoryAdjustResultSchema>;
export type AdminOrderListItem = z.infer<typeof AdminOrderListItemSchema>;
export type AdminOrderList = z.infer<typeof AdminOrderListSchema>;
export type OrderEvent = z.infer<typeof OrderEventSchema>;
export type AdminOrder = z.infer<typeof AdminOrderSchema>;
export type OrderUpdate = z.infer<typeof OrderUpdateSchema>;
export type AdminCustomerListItem = z.infer<typeof AdminCustomerListItemSchema>;
export type AdminCustomerList = z.infer<typeof AdminCustomerListSchema>;
export type AdminCustomer = z.infer<typeof AdminCustomerSchema>;
export type AdminHomeContent = z.infer<typeof AdminHomeContentSchema>;
export type HomeContentInput = z.infer<typeof HomeContentInputSchema>;
export type AdminSettings = z.infer<typeof AdminSettingsSchema>;
export type StoreSettingsInput = z.infer<typeof StoreSettingsInputSchema>;
export type ShippingMethodInput = z.infer<typeof ShippingMethodInputSchema>;
export type Dashboard = z.infer<typeof DashboardSchema>;
export type NewsletterSubscriber = z.infer<typeof NewsletterSubscriberSchema>;
export type NewsletterList = z.infer<typeof NewsletterListSchema>;
export type AdminErrorCode = z.infer<typeof AdminErrorCodeSchema>;

export interface AdminProductListQuery {
  q?: string;
  category?: string;
  status?: 'active' | 'archived' | 'all';
  stock?: 'in_stock' | 'low_stock' | 'out_of_stock';
  sort?: 'updated-desc' | 'name-asc' | 'price-asc' | 'price-desc' | 'stock-asc';
  page?: number;
  pageSize?: number;
}

export interface AdminOrderListQuery {
  q?: string;
  status?: string;
  paymentStatus?: string;
  from?: string;
  to?: string;
  sort?: 'placed-desc' | 'placed-asc' | 'total-desc';
  page?: number;
  pageSize?: number;
}

export interface AdminCustomerListQuery {
  q?: string;
  sort?: 'created-desc' | 'spent-desc' | 'name-asc';
  page?: number;
  pageSize?: number;
}

export interface InventoryQuery {
  q?: string;
  stock?: 'in_stock' | 'low_stock' | 'out_of_stock' | 'all';
  page?: number;
  pageSize?: number;
}

export interface MediaQuery {
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface NewsletterQuery {
  q?: string;
  page?: number;
  pageSize?: number;
}

export type Uploader = (
  path: string,
  form: FormData,
  onProgress?: (fraction: number) => void,
) => Promise<ApiResponse>;
