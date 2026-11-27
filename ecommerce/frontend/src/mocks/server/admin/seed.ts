import fs from 'node:fs';
import path from 'node:path';
import type { OrderEvent } from '@/lib/admin/types';
import type { Order, Product } from '@/lib/api/types';
import type { MockDb, MockOrder, MockUser } from '../db';
import staffFixture from '../../fixtures/staff.json';

export function mulberry32(seed: number): () => number {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEMO_NAMES = [
  ['Anisul', 'Islam'],
  ['Farhana', 'Ahmed'],
  ['Tanvir', 'Hasan'],
  ['Nusrat', 'Jahan'],
  ['Mahmudur', 'Rahman'],
  ['Sabrina', 'Khan'],
  ['Kamrul', 'Hassan'],
  ['Sharmin', 'Akter'],
  ['Arif', 'Hossain'],
  ['Rima', 'Sultana'],
  ['Zubair', 'Ahmed'],
  ['Nasrin', 'Parvin'],
];

export function seedAdmin(db: MockDb): void {
  // Staff
  db.staff = staffFixture.items.map((s) => ({
    ...s,
    role: s.role as 'admin' | 'viewer',
    lastSignInAt: null,
  }));
  db.adminSessions = new Map();
  db.adminSignInFailures = new Map();
  db.mediaBlobs = new Map();
  db.archivedProducts = [];
  db.productMeta = new Map();
  db.categoryMeta = new Map();
  db.orderMeta = new Map();
  db.homeUpdatedAt = '2026-06-01T09:00:00Z';
  db.settingsUpdatedAt = '2026-06-01T09:00:00Z';
  db.demoCustomers = [];
  db.demoOrders = [];
  db.newsletterDates = new Map();

  // 1. Media
  const urlMap = new Map<string, { url: string; alt: string; width: number; height: number; createdAt: string }>();

  // Collect from products
  for (const prod of db.products) {
    for (const img of prod.images) {
      if (!urlMap.has(img.url)) {
        urlMap.set(img.url, {
          url: img.url,
          alt: img.alt || prod.name,
          width: img.width || 1600,
          height: img.height || 2000,
          createdAt: '2026-06-01T09:00:00Z',
        });
      }
    }
  }

  // Collect from categories
  for (const cat of db.categories.items) {
    if (cat.image && !urlMap.has(cat.image.url)) {
      urlMap.set(cat.image.url, {
        url: cat.image.url,
        alt: cat.image.alt || cat.name,
        width: cat.image.width || 1600,
        height: cat.image.height || 2000,
        createdAt: '2026-06-01T09:00:00Z',
      });
    }
  }

  // Collect from home
  if (db.home?.hero?.image && !urlMap.has(db.home.hero.image.url)) {
    urlMap.set(db.home.hero.image.url, {
      url: db.home.hero.image.url,
      alt: db.home.hero.image.alt || 'Hero',
      width: db.home.hero.image.width || 1600,
      height: db.home.hero.image.height || 2000,
      createdAt: '2026-06-01T09:00:00Z',
    });
  }
  if (db.home?.editorial?.image && !urlMap.has(db.home.editorial.image.url)) {
    urlMap.set(db.home.editorial.image.url, {
      url: db.home.editorial.image.url,
      alt: db.home.editorial.image.alt || 'Editorial',
      width: db.home.editorial.image.width || 1600,
      height: db.home.editorial.image.height || 2000,
      createdAt: '2026-06-01T09:00:00Z',
    });
  }

  const mediaList = [];
  const mediaUrlToId = new Map<string, string>();
  let mediaSeq = 1;

  for (const [url, item] of urlMap.entries()) {
    const id = `med_${String(mediaSeq++).padStart(4, '0')}`;
    mediaUrlToId.set(url, id);

    let sizeBytes = 0;
    try {
      const cleanPath = url.replace(/^\/+/, '');
      const filePath = path.join(process.cwd(), 'public', cleanPath);
      sizeBytes = fs.statSync(filePath).size;
    } catch {
      sizeBytes = 0;
    }

    const filename = url.split('/').pop() || 'image.jpg';

    // compute usage
    const usage: { kind: 'product' | 'category' | 'home'; id: string; label: string }[] = [];
    for (const prod of db.products) {
      if (prod.images.some((i) => i.url === url)) {
        usage.push({ kind: 'product', id: prod.id, label: prod.name });
      }
    }
    for (const cat of db.categories.items) {
      if (cat.image?.url === url) {
        usage.push({ kind: 'category', id: cat.id, label: cat.name });
      }
    }
    if (db.home?.hero?.image?.url === url || db.home?.editorial?.image?.url === url) {
      usage.push({ kind: 'home', id: 'home', label: 'Home page' });
    }

    mediaList.push({
      id,
      url,
      alt: item.alt,
      width: item.width,
      height: item.height,
      contentType: 'image/jpeg',
      sizeBytes,
      filename,
      createdAt: item.createdAt,
      usage,
    });
  }

  db.media = mediaList;

  // 2. Product and Category meta
  for (let i = 0; i < db.products.length; i++) {
    const prod = db.products[i];
    const createdAt = '2026-06-01T09:00:00Z';
    db.productMeta.set(prod.id, {
      isActive: true,
      position: i,
      createdAt,
      updatedAt: createdAt,
      images: prod.images.map((img) => ({
        mediaId: mediaUrlToId.get(img.url) || 'med_0001',
        alt: img.alt,
      })),
    });
  }

  for (let i = 0; i < db.categories.items.length; i++) {
    const cat = db.categories.items[i];
    const createdAt = '2026-06-01T09:00:00Z';
    db.categoryMeta.set(cat.id, {
      position: i,
      createdAt,
      updatedAt: createdAt,
      imageMediaId: cat.image ? mediaUrlToId.get(cat.image.url) || null : null,
    });
  }

  // 3. Demo customers (12)
  const now = Date.now();
  for (let i = 0; i < DEMO_NAMES.length; i++) {
    const [first, last] = DEMO_NAMES[i];
    const dayOffset = 80 - Math.round((i * (80 - 5)) / 11);
    const createdAt = new Date(now - dayOffset * 86400000).toISOString();
    const id = `cus_d${String(i + 1).padStart(2, '0')}`;
    const email = `${first.toLowerCase()}.${last.toLowerCase()}@example.com`;
    db.demoCustomers.push({
      id,
      firstName: first,
      lastName: last,
      email,
      password: 'demo-pass-123',
      createdAt,
    });

    if (i % 3 === 0) {
      db.newsletter.add(email);
      db.newsletterDates.set(email, createdAt);
    }
  }

  // 4. Demo orders (36)
  const rand = mulberry32(42);
  const activeProducts = db.products;
  const stdMethod =
    db.store.shippingMethods.find((m) => m.id === 'standard') || db.store.shippingMethods[0];
  const freeThreshold = db.store.freeShippingThreshold;
  const taxRateBps = db.store.taxRateBps;

  for (let i = 0; i < 36; i++) {
    const orderSeq = i + 1;
    const orderNumber = `AUR-0900${String(orderSeq).padStart(2, '0')}`;

    // Pinned orders check
    let daysAgo = 0;
    let isPinned = false;
    if (orderSeq === 36) {
      daysAgo = 1;
      isPinned = true;
    } else if (orderSeq === 35) {
      daysAgo = 2;
      isPinned = true;
    } else if (orderSeq === 34) {
      daysAgo = 3;
      isPinned = true;
    } else {
      daysAgo = Math.floor(4 + rand() * 85);
    }

    const placedAt = new Date(now - daysAgo * 86400000).toISOString();
    const placedTime = new Date(placedAt).getTime();

    // 1-3 random lines
    const lineCount = 1 + Math.floor(rand() * 3);
    const lines = [];
    let subtotalAmount = 0;

    for (let l = 0; l < lineCount; l++) {
      const p = activeProducts[Math.floor(rand() * activeProducts.length)];
      const v = p.variants[Math.floor(rand() * p.variants.length)];
      const qty = 1 + Math.floor(rand() * 2);
      const lineTotal = v.price.amount * qty;
      subtotalAmount += lineTotal;
      lines.push({
        id: `line_${orderNumber}_${l + 1}`,
        productSlug: p.slug,
        productName: p.name,
        variantTitle: v.title,
        sku: v.sku,
        image: p.images[0] || null,
        unitPrice: v.price,
        quantity: qty,
        lineTotal: { amount: lineTotal, currency: 'BDT' as const },
      });
    }

    const isFreeShipping = freeThreshold ? subtotalAmount >= freeThreshold.amount : false;
    const shippingAmount = isFreeShipping ? 0 : stdMethod.price.amount;
    const taxAmount = Math.round((subtotalAmount * taxRateBps) / 10000);
    const totalAmount = subtotalAmount + shippingAmount + taxAmount;

    // Customer
    const customer = db.demoCustomers[Math.floor(rand() * db.demoCustomers.length)];

    // Status & payment
    let status: 'placed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' = 'placed';
    let paymentStatus: 'pending' | 'paid' | 'refunded' = 'pending';

    if (isPinned) {
      status = 'placed';
      paymentStatus = 'pending';
    } else if (orderSeq % 9 === 0) {
      // 9, 18, 27
      status = 'cancelled';
      paymentStatus = 'pending';
    } else {
      if (daysAgo <= 2) {
        status = 'placed';
        paymentStatus = 'pending';
      } else if (daysAgo <= 5) {
        status = 'processing';
        paymentStatus = 'pending';
      } else if (daysAgo <= 10) {
        status = 'shipped';
        paymentStatus = 'pending';
      } else {
        status = 'delivered';
        paymentStatus = 'paid';
      }
    }

    // History
    const history: OrderEvent[] = [
      {
        at: placedAt,
        type: 'placed',
        from: null,
        to: null,
        by: 'Customer',
        note: null,
      },
    ];

    if (status === 'processing') {
      history.push({
        at: new Date(placedTime + 3600000).toISOString(),
        type: 'status',
        from: 'placed',
        to: 'processing',
        by: 'Rahim Uddin',
        note: null,
      });
    } else if (status === 'shipped') {
      history.push({
        at: new Date(placedTime + 3600000).toISOString(),
        type: 'status',
        from: 'placed',
        to: 'processing',
        by: 'Rahim Uddin',
        note: null,
      });
      history.push({
        at: new Date(placedTime + 7200000).toISOString(),
        type: 'status',
        from: 'processing',
        to: 'shipped',
        by: 'Rahim Uddin',
        note: null,
      });
    } else if (status === 'delivered') {
      history.push({
        at: new Date(placedTime + 3600000).toISOString(),
        type: 'status',
        from: 'placed',
        to: 'processing',
        by: 'Rahim Uddin',
        note: null,
      });
      history.push({
        at: new Date(placedTime + 7200000).toISOString(),
        type: 'status',
        from: 'processing',
        to: 'shipped',
        by: 'Rahim Uddin',
        note: null,
      });
      history.push({
        at: new Date(placedTime + 86400000).toISOString(),
        type: 'status',
        from: 'shipped',
        to: 'delivered',
        by: 'Rahim Uddin',
        note: null,
      });
      history.push({
        at: new Date(placedTime + 86400000).toISOString(),
        type: 'payment',
        from: 'pending',
        to: 'paid',
        by: 'Rahim Uddin',
        note: null,
      });
    } else if (status === 'cancelled') {
      history.push({
        at: new Date(placedTime + 3600000).toISOString(),
        type: 'status',
        from: 'placed',
        to: 'cancelled',
        by: 'Rahim Uddin',
        note: 'Customer requested cancellation',
      });
    }

    const demoOrder: MockOrder = {
      id: `ord_demo_${orderSeq}`,
      number: orderNumber,
      status,
      paymentStatus,
      placedAt,
      email: customer.email,
      phone: '01711000000',
      shippingAddress: {
        firstName: customer.firstName,
        lastName: customer.lastName,
        line1: '123 Gulshan Ave',
        line2: null,
        city: 'Dhaka',
        postalCode: '1212',
        countryCode: 'BD',
      },
      shippingMethod: {
        id: stdMethod.id,
        label: stdMethod.label,
        price: stdMethod.price,
      },
      paymentMethod: {
        id: 'cod',
        label: 'Cash on delivery',
      },
      lines,
      subtotal: { amount: subtotalAmount, currency: 'BDT' },
      shipping: { amount: shippingAmount, currency: 'BDT' },
      tax: { amount: taxAmount, currency: 'BDT' },
      total: { amount: totalAmount, currency: 'BDT' },
      note: null,
      customerId: customer.id,
      confirmationToken: `tok_demo_${orderSeq}`,
    };

    db.demoOrders.push(demoOrder);
    db.orderMeta.set(orderNumber, {
      updatedAt: placedAt,
      staffNote: null,
      history,
    });
  }

  // Also init orderMeta for existing 3 storefront orders
  for (const o of db.orders) {
    if (!db.orderMeta.has(o.number)) {
      db.orderMeta.set(o.number, {
        updatedAt: o.placedAt,
        staffNote: null,
        history: [
          {
            at: o.placedAt,
            type: 'placed',
            from: null,
            to: null,
            by: 'Customer',
            note: null,
          },
        ],
      });
    }
  }
}
