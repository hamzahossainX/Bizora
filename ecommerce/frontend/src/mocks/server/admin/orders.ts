import type { AdminOrder, AdminOrderListItem } from '@/lib/admin/types';
import { getDb, recomputeStock } from '../db';
import { apiError, json, type MockRequest, type MockResponse, queryOne } from '../http';
import { requireStaff } from './session';

const ORDER_STATUS_TRANSITIONS: Record<string, string[]> = {
  placed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

const PAYMENT_STATUS_TRANSITIONS: Record<string, string[]> = {
  pending: ['paid'],
  paid: ['refunded'],
  refunded: [],
};

function getAllOrders() {
  const db = getDb();
  return [...db.orders, ...db.demoOrders];
}

function toAdminOrderListItem(o: ReturnType<typeof getAllOrders>[number]): AdminOrderListItem {
  return {
    number: o.number,
    status: o.status,
    paymentStatus: o.paymentStatus,
    placedAt: o.placedAt,
    customer: {
      id: o.customerId,
      name: `${o.shippingAddress.firstName} ${o.shippingAddress.lastName}`,
      email: o.email,
    },
    itemCount: o.lines.reduce((s, l) => s + l.quantity, 0),
    total: o.total,
    paymentMethodLabel: o.paymentMethod.label,
  };
}

function toAdminOrder(o: ReturnType<typeof getAllOrders>[number]): AdminOrder {
  const db = getDb();
  const meta = db.orderMeta.get(o.number);
  return {
    ...o,
    customerId: o.customerId,
    staffNote: meta?.staffNote ?? null,
    history: meta?.history ?? [],
    updatedAt: meta?.updatedAt || o.placedAt,
  };
}

export function listOrders(query?: Record<string, string | string[] | undefined>): MockResponse {
  const all = getAllOrders();
  const q = (queryOne(query, 'q') || '').toLowerCase().trim();
  const status = queryOne(query, 'status');
  const paymentStatus = queryOne(query, 'paymentStatus');
  const from = queryOne(query, 'from');
  const to = queryOne(query, 'to');
  const sort = queryOne(query, 'sort') || 'placed-desc';

  const dhakaFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' });

  const filtered = all.filter((o) => {
    if (status && o.status !== status) return false;
    if (paymentStatus && o.paymentStatus !== paymentStatus) return false;

    const orderDate = dhakaFormatter.format(new Date(o.placedAt));
    if (from && orderDate < from) return false;
    if (to && orderDate > to) return false;

    if (q) {
      const matchNum = o.number.toLowerCase().includes(q);
      const matchEmail = o.email.toLowerCase().includes(q);
      const matchFirst = o.shippingAddress.firstName.toLowerCase().includes(q);
      const matchLast = o.shippingAddress.lastName.toLowerCase().includes(q);
      const matchFullName = `${matchFirst} ${matchLast}`.includes(q);
      if (!matchNum && !matchEmail && !matchFirst && !matchLast && !matchFullName) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    const timeA = new Date(a.placedAt).getTime();
    const timeB = new Date(b.placedAt).getTime();
    if (sort === 'placed-desc') return timeB - timeA;
    if (sort === 'placed-asc') return timeA - timeB;
    if (sort === 'total-desc') return b.total.amount - a.total.amount;
    return 0;
  });

  const totalItems = filtered.length;
  const pageStr = queryOne(query, 'page');
  const pageSizeStr = queryOne(query, 'pageSize');
  const page = pageStr && /^\d+$/.test(pageStr) ? Math.max(1, parseInt(pageStr, 10)) : 1;
  const pageSize =
    pageSizeStr && /^\d+$/.test(pageSizeStr)
      ? Math.min(100, Math.max(1, parseInt(pageSizeStr, 10)))
      : 25;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const offset = (page - 1) * pageSize;
  const items = filtered.slice(offset, offset + pageSize).map(toAdminOrderListItem);

  return json(200, {
    items,
    page,
    pageSize,
    totalItems,
    totalPages,
  });
}

export function getOrder(orderNumber: string): MockResponse {
  const all = getAllOrders();
  const order = all.find((o) => o.number === orderNumber);
  if (!order) {
    return apiError(404, 'NOT_FOUND', 'Order not found.');
  }
  return json(200, toAdminOrder(order));
}

export function updateOrder(req: MockRequest, orderNumber: string): MockResponse {
  const all = getAllOrders();
  const order = all.find((o) => o.number === orderNumber);
  if (!order) {
    return apiError(404, 'NOT_FOUND', 'Order not found.');
  }

  const db = getDb();
  let meta = db.orderMeta.get(order.number);
  if (!meta) {
    meta = {
      updatedAt: order.placedAt,
      staffNote: null,
      history: [],
    };
    db.orderMeta.set(order.number, meta);
  }

  const current = toAdminOrder(order);

  const body = req.body as {
    status?: string;
    paymentStatus?: string;
    staffNote?: string | null;
    expectedUpdatedAt?: string;
  };

  // Stale write check
  if (body.expectedUpdatedAt && meta.updatedAt && body.expectedUpdatedAt !== meta.updatedAt) {
    return apiError(
      409,
      'STALE_WRITE',
      'Someone else changed this while you were editing. Review the latest version.',
      null,
      { current },
    );
  }

  // Transitions check
  if (body.status && body.status !== order.status) {
    const allowed = ORDER_STATUS_TRANSITIONS[order.status] || [];
    if (!allowed.includes(body.status)) {
      return apiError(
        409,
        'INVALID_TRANSITION',
        "This change isn't allowed from the current status.",
        null,
        {
          field: 'status',
          from: order.status,
          to: body.status,
          allowed,
        },
      );
    }
  }

  if (body.paymentStatus && body.paymentStatus !== order.paymentStatus) {
    const allowed = PAYMENT_STATUS_TRANSITIONS[order.paymentStatus] || [];
    if (!allowed.includes(body.paymentStatus)) {
      return apiError(
        409,
        'INVALID_TRANSITION',
        "This change isn't allowed from the current status.",
        null,
        {
          field: 'paymentStatus',
          from: order.paymentStatus,
          to: body.paymentStatus,
          allowed,
        },
      );
    }
  }

  const staffResult = requireStaff(req);
  const staffName = 'staff' in staffResult ? staffResult.staff.name : 'Rahim Uddin';
  const now = new Date().toISOString();

  // If cancelling, restock each line by SKU
  if (body.status === 'cancelled' && order.status !== 'cancelled') {
    for (const line of order.lines) {
      for (const p of db.products) {
        const v = p.variants.find((variant) => variant.sku === line.sku);
        if (v) {
          v.availableQuantity += line.quantity;
          v.stockStatus =
            v.availableQuantity <= 0
              ? 'out_of_stock'
              : v.availableQuantity <= 5
                ? 'low_stock'
                : 'in_stock';
          recomputeStock(p);
          const pMeta = db.productMeta.get(p.id);
          if (pMeta) pMeta.updatedAt = now;
          break;
        }
      }
    }
  }

  if (body.status && body.status !== order.status) {
    meta.history.push({
      at: now,
      type: 'status',
      from: order.status,
      to: body.status,
      by: staffName,
      note: null,
    });
    order.status = body.status as (typeof order)['status'];
  }

  if (body.paymentStatus && body.paymentStatus !== order.paymentStatus) {
    meta.history.push({
      at: now,
      type: 'payment',
      from: order.paymentStatus,
      to: body.paymentStatus,
      by: staffName,
      note: null,
    });
    order.paymentStatus = body.paymentStatus as (typeof order)['paymentStatus'];
  }

  if (body.staffNote !== undefined && body.staffNote !== meta.staffNote) {
    meta.staffNote = body.staffNote;
    meta.history.push({
      at: now,
      type: 'note',
      from: null,
      to: null,
      by: staffName,
      note: body.staffNote,
    });
  }

  meta.updatedAt = now;
  return json(200, toAdminOrder(order));
}
