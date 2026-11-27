import { ShippingMethodInputSchema, StoreSettingsInputSchema } from '@/lib/admin/schemas';
import type { AdminSettings } from '@/lib/admin/types';
import type { ShippingMethod } from '@/lib/api/types';
import { getDb } from '../db';
import { apiError, json, type MockRequest, type MockResponse, zodFields } from '../http';

function getAdminSettings(): AdminSettings {
  const db = getDb();
  if (!db.inactiveShippingMethods) {
    db.inactiveShippingMethods = [];
  }

  const active = db.store.shippingMethods.map((m, i) => ({
    ...m,
    isActive: true,
    position: 'position' in m && typeof m.position === 'number' ? m.position : i,
  }));
  const inactive = db.inactiveShippingMethods.map((m, i) => ({
    ...m,
    isActive: false,
    position: 'position' in m && typeof m.position === 'number' ? m.position : active.length + i,
  }));

  const shippingMethods = [...active, ...inactive].sort((a, b) => a.position - b.position);

  const paymentMethods = db.store.paymentMethods.map((m, i) => ({
    ...m,
    position: 'position' in m && typeof m.position === 'number' ? m.position : i,
  }));

  return {
    store: {
      name: db.store.name,
      tagline: db.store.tagline,
      supportEmail: db.store.supportEmail,
      currency: db.store.currency,
      locale: db.store.locale,
      taxRateBps: db.store.taxRateBps,
      taxLabel: db.store.taxLabel,
      maxQuantityPerLine: db.store.maxQuantityPerLine,
      freeShippingThreshold: db.store.freeShippingThreshold,
    },
    shippingMethods,
    paymentMethods,
    countries: [{ code: 'BD', name: 'Bangladesh' }],
    updatedAt: db.settingsUpdatedAt || '2026-06-01T09:00:00Z',
  };
}

export function getSettings(): MockResponse {
  return json(200, getAdminSettings());
}

export function updateStore(req: MockRequest): MockResponse {
  const db = getDb();
  const current = getAdminSettings();

  const parseResult = StoreSettingsInputSchema.safeParse(req.body);
  if (!parseResult.success) {
    return apiError(400, 'VALIDATION_FAILED', 'Validation failed.', zodFields(parseResult.error));
  }
  const input = parseResult.data;

  if (
    input.expectedUpdatedAt &&
    db.settingsUpdatedAt &&
    input.expectedUpdatedAt !== db.settingsUpdatedAt
  ) {
    return apiError(
      409,
      'STALE_WRITE',
      'Someone else changed this while you were editing. Review the latest version.',
      null,
      { current },
    );
  }

  db.store.name = input.name;
  db.store.tagline = input.tagline;
  db.store.supportEmail = input.supportEmail;
  db.store.taxRateBps = input.taxRateBps;
  db.store.taxLabel = input.taxLabel;
  db.store.maxQuantityPerLine = input.maxQuantityPerLine;
  db.store.freeShippingThreshold = input.freeShippingThreshold;

  db.settingsUpdatedAt = new Date().toISOString();
  return json(200, getAdminSettings());
}

export function createShippingMethod(req: MockRequest): MockResponse {
  const db = getDb();
  if (!db.inactiveShippingMethods) db.inactiveShippingMethods = [];

  const body =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
  if (!body?.id || typeof body.id !== 'string') {
    return apiError(400, 'VALIDATION_FAILED', 'ID is required.', {
      id: ['ID is required.'],
    });
  }

  const parseResult = ShippingMethodInputSchema.safeParse(req.body);
  if (!parseResult.success) {
    return apiError(400, 'VALIDATION_FAILED', 'Validation failed.', zodFields(parseResult.error));
  }
  const input = parseResult.data;

  const id = body.id;
  const all = [...db.store.shippingMethods, ...db.inactiveShippingMethods];
  if (all.some((m) => m.id === id)) {
    return apiError(409, 'SLUG_TAKEN', 'This ID is already used.', {
      id: ['This ID is already used.'],
    });
  }

  const newMethod: ShippingMethod & { position: number } = {
    id,
    label: input.label,
    description: input.description,
    price: input.price,
    freeOverThreshold: input.freeOverThreshold,
    estimatedDays: input.estimatedDays,
    position: all.length,
  };

  if (input.isActive) {
    db.store.shippingMethods.push(newMethod);
  } else {
    db.inactiveShippingMethods.push(newMethod);
  }

  db.settingsUpdatedAt = new Date().toISOString();
  return json(201, getAdminSettings());
}

export function updateShippingMethod(req: MockRequest, id: string): MockResponse {
  const db = getDb();
  if (!db.inactiveShippingMethods) db.inactiveShippingMethods = [];

  const activeIdx = db.store.shippingMethods.findIndex((m) => m.id === id);
  const inactiveIdx = db.inactiveShippingMethods.findIndex((m) => m.id === id);
  if (activeIdx < 0 && inactiveIdx < 0) {
    return apiError(404, 'NOT_FOUND', 'Shipping method not found.');
  }

  const parseResult = ShippingMethodInputSchema.safeParse(req.body);
  if (!parseResult.success) {
    return apiError(400, 'VALIDATION_FAILED', 'Validation failed.', zodFields(parseResult.error));
  }
  const input = parseResult.data;

  const wasActive = activeIdx >= 0;
  if (wasActive && !input.isActive) {
    if (db.store.shippingMethods.length <= 1) {
      return apiError(409, 'LAST_SHIPPING_METHOD', 'Keep at least one active delivery method.');
    }
  }

  const existing = wasActive
    ? db.store.shippingMethods[activeIdx]
    : db.inactiveShippingMethods[inactiveIdx];

  const updated: ShippingMethod & { position: number } = {
    id: existing.id,
    label: input.label,
    description: input.description,
    price: input.price,
    freeOverThreshold: input.freeOverThreshold,
    estimatedDays: input.estimatedDays,
    position:
      'position' in existing && typeof existing.position === 'number' ? existing.position : 0,
  };

  if (wasActive) db.store.shippingMethods.splice(activeIdx, 1);
  else db.inactiveShippingMethods.splice(inactiveIdx, 1);

  if (input.isActive) {
    db.store.shippingMethods.push(updated);
  } else {
    db.inactiveShippingMethods.push(updated);
  }

  db.settingsUpdatedAt = new Date().toISOString();
  return json(200, getAdminSettings());
}

export function deleteShippingMethod(req: MockRequest, id: string): MockResponse {
  const db = getDb();
  if (!db.inactiveShippingMethods) db.inactiveShippingMethods = [];

  const activeIdx = db.store.shippingMethods.findIndex((m) => m.id === id);
  const inactiveIdx = db.inactiveShippingMethods.findIndex((m) => m.id === id);
  if (activeIdx < 0 && inactiveIdx < 0) {
    return apiError(404, 'NOT_FOUND', 'Shipping method not found.');
  }

  if (activeIdx >= 0) {
    if (db.store.shippingMethods.length <= 1) {
      return apiError(409, 'LAST_SHIPPING_METHOD', 'Keep at least one active delivery method.');
    }
    db.store.shippingMethods.splice(activeIdx, 1);
  } else {
    db.inactiveShippingMethods.splice(inactiveIdx, 1);
  }

  db.settingsUpdatedAt = new Date().toISOString();
  return json(200, getAdminSettings());
}

export function setPaymentEnabled(req: MockRequest, id: string): MockResponse {
  const db = getDb();
  const method = db.store.paymentMethods.find((m) => m.id === id);
  if (!method) {
    return apiError(404, 'NOT_FOUND', 'Payment method not found.');
  }

  const body = req.body as { enabled?: boolean };
  if (typeof body?.enabled !== 'boolean') {
    return apiError(400, 'VALIDATION_FAILED', 'enabled must be a boolean.');
  }

  if (method.enabled && !body.enabled) {
    const enabledCount = db.store.paymentMethods.filter((m) => m.enabled).length;
    if (enabledCount <= 1) {
      return apiError(409, 'LAST_PAYMENT_METHOD', 'Keep at least one payment method enabled.');
    }
  }

  method.enabled = body.enabled;
  db.settingsUpdatedAt = new Date().toISOString();
  return json(200, getAdminSettings());
}
