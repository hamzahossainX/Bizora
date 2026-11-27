import type {
  CategoryList,
  Customer,
  HomeContent,
  Order,
  Product,
  ShippingMethod,
  StoreConfig,
} from '@/lib/api/types';
import type { Media, OrderEvent, StaffUser } from '@/lib/admin/types';
import type { MockResponse } from './http';
import { seedAdmin } from './admin/seed';

import storeFixture from '../fixtures/store.json';
import homeFixture from '../fixtures/home.json';
import categoriesFixture from '../fixtures/categories.json';
import productsFixture from '../fixtures/products.json';
import usersFixture from '../fixtures/users.json';
import ordersFixture from '../fixtures/orders.json';

export type MockCartLine = { id: string; variantId: string; quantity: number };
export type MockCart = {
  id: string;
  customerId: string | null;
  lines: MockCartLine[];
  updatedAt: string;
};
export type MockUser = Customer & { password: string };
export type MockOrder = Order & { customerId: string | null; confirmationToken: string };

export type MockStaff = StaffUser & { password: string };

export type MockDb = {
  store: StoreConfig;
  home: HomeContent;
  categories: CategoryList;
  products: Product[];
  users: MockUser[];
  carts: Map<string, MockCart>;
  sessions: Map<string, string /* customerId */>;
  orders: MockOrder[];
  idempotency: Map<string, { bodyHash: string; response: MockResponse }>;
  signInFailures: Map<string, number[]>;
  newsletter: Set<string>;
  nextOrderSeq: number;

  // Admin extensions
  staff: MockStaff[];
  adminSessions: Map<string, string /* staffId */>;
  adminSignInFailures: Map<string, number[]>;
  media: Media[];
  mediaBlobs: Map<string, { contentType: string; bytes: Uint8Array<ArrayBuffer> }>;
  productMeta: Map<
    string /* productId */,
    {
      isActive: boolean;
      position: number;
      createdAt: string;
      updatedAt: string;
      images: { mediaId: string; alt: string }[];
    }
  >;
  categoryMeta: Map<
    string /* categoryId */,
    {
      position: number;
      createdAt: string;
      updatedAt: string;
      imageMediaId: string | null;
    }
  >;
  archivedProducts: Product[];
  orderMeta: Map<
    string /* order number */,
    {
      updatedAt: string;
      staffNote: string | null;
      history: OrderEvent[];
    }
  >;
  homeUpdatedAt: string;
  settingsUpdatedAt: string;
  demoCustomers: MockUser[];
  demoOrders: MockOrder[];
  inactiveShippingMethods?: ShippingMethod[];
  newsletterDates?: Map<string, string>;
};

declare global {
  var __aureloMockDb: MockDb | undefined;
}

function initDb(): MockDb {
  const db: MockDb = {
    store: structuredClone(storeFixture) as StoreConfig,
    home: structuredClone(homeFixture) as HomeContent,
    categories: structuredClone(categoriesFixture) as CategoryList,
    products: structuredClone(productsFixture.items) as Product[],
    users: structuredClone(usersFixture.items) as MockUser[],
    carts: new Map(),
    sessions: new Map(),
    orders: structuredClone(ordersFixture.items) as MockOrder[],
    idempotency: new Map(),
    signInFailures: new Map(),
    newsletter: new Set(),
    nextOrderSeq: 200,

    staff: [],
    adminSessions: new Map(),
    adminSignInFailures: new Map(),
    media: [],
    mediaBlobs: new Map(),
    productMeta: new Map(),
    categoryMeta: new Map(),
    archivedProducts: [],
    orderMeta: new Map(),
    homeUpdatedAt: '2026-06-01T09:00:00Z',
    settingsUpdatedAt: '2026-06-01T09:00:00Z',
    demoCustomers: [],
    demoOrders: [],
    inactiveShippingMethods: [],
    newsletterDates: new Map(),
  };

  seedAdmin(db);
  return db;
}

export function getDb(): MockDb {
  if (!globalThis.__aureloMockDb) {
    globalThis.__aureloMockDb = initDb();
  }
  return globalThis.__aureloMockDb;
}

export function resetMockDb(): MockDb {
  globalThis.__aureloMockDb = initDb();
  return globalThis.__aureloMockDb;
}

export function recomputeStock(product: Product): void {
  for (const variant of product.variants) {
    if (variant.availableQuantity <= 0) {
      variant.stockStatus = 'out_of_stock';
    } else if (variant.availableQuantity <= 5) {
      variant.stockStatus = 'low_stock';
    } else {
      variant.stockStatus = 'in_stock';
    }
  }

  if (product.variants.some((v) => v.stockStatus === 'in_stock')) {
    product.stockStatus = 'in_stock';
  } else if (product.variants.some((v) => v.stockStatus === 'low_stock')) {
    product.stockStatus = 'low_stock';
  } else {
    product.stockStatus = 'out_of_stock';
  }

  const firstAvail = product.variants.find((v) => v.availableQuantity > 0);
  product.defaultVariantId = firstAvail ? firstAvail.id : product.variants[0].id;
}

export function findVariant(
  variantId: string,
): { product: Product; variant: Product['variants'][number] } | null {
  const db = getDb();
  for (const prod of db.products) {
    const v = prod.variants.find((item) => item.id === variantId);
    if (v) {
      return { product: prod, variant: v };
    }
  }
  return null;
}
