import type {
  AdminCustomer,
  AdminCustomerListItem,
  AdminOrderListItem,
} from '@/lib/admin/types';
import { getDb } from '../db';
import { apiError, json, type MockResponse, queryOne } from '../http';

function getAllCustomers() {
  const db = getDb();
  return [...db.users, ...db.demoCustomers];
}

function computeCustomerStats(user: ReturnType<typeof getAllCustomers>[number]) {
  const db = getDb();
  const allOrders = [...db.orders, ...db.demoOrders];
  const lowerEmail = user.email.toLowerCase();

  const userOrders = allOrders.filter(
    (o) => o.customerId === user.id || o.email.toLowerCase() === lowerEmail,
  );

  const nonCancelled = userOrders.filter((o) => o.status !== 'cancelled');
  const totalAmount = nonCancelled.reduce((sum, o) => sum + o.total.amount, 0);

  const sortedOrders = [...userOrders].sort(
    (a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime(),
  );
  const lastOrderAt = sortedOrders.length > 0 ? sortedOrders[0].placedAt : null;
  const newsletterSubscribed = db.newsletter.has(lowerEmail);

  return {
    orderCount: userOrders.length,
    totalSpent: { amount: totalAmount, currency: 'BDT' as const },
    lastOrderAt,
    newsletterSubscribed,
    recentOrders: sortedOrders.slice(0, 20).map((o) => ({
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
    })),
  };
}

export function listCustomers(
  query?: Record<string, string | string[] | undefined>,
): MockResponse {
  const all = getAllCustomers();
  const q = (queryOne(query, 'q') || '').toLowerCase().trim();
  const sort = queryOne(query, 'sort') || 'created-desc';

  const enriched = all.map((u) => {
    const stats = computeCustomerStats(u);
    const item: AdminCustomerListItem = {
      id: u.id,
      email: u.email,
      firstName: u.firstName,
      lastName: u.lastName,
      createdAt: u.createdAt,
      isActive: true,
      orderCount: stats.orderCount,
      totalSpent: stats.totalSpent,
      lastOrderAt: stats.lastOrderAt,
    };
    return item;
  });

  let filtered = enriched;
  if (q) {
    filtered = filtered.filter(
      (c) =>
        c.email.toLowerCase().includes(q) ||
        c.firstName.toLowerCase().includes(q) ||
        c.lastName.toLowerCase().includes(q) ||
        `${c.firstName} ${c.lastName}`.toLowerCase().includes(q),
    );
  }

  filtered.sort((a, b) => {
    if (sort === 'created-desc') {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    if (sort === 'spent-desc') {
      return b.totalSpent.amount - a.totalSpent.amount;
    }
    if (sort === 'name-asc') {
      return `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
    }
    return 0;
  });

  const totalItems = filtered.length;
  const pageStr = queryOne(query, 'page');
  const pageSizeStr = queryOne(query, 'pageSize');
  const page = pageStr && /^\d+$/.test(pageStr) ? Math.max(1, parseInt(pageStr, 10)) : 1;
  const pageSize =
    pageSizeStr && /^\d+$/.test(pageSizeStr) ? Math.min(100, Math.max(1, parseInt(pageSizeStr, 10))) : 25;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const offset = (page - 1) * pageSize;
  const items = filtered.slice(offset, offset + pageSize);

  return json(200, {
    items,
    page,
    pageSize,
    totalItems,
    totalPages,
  });
}

export function getCustomer(id: string): MockResponse {
  const all = getAllCustomers();
  const user = all.find((u) => u.id === id);
  if (!user) {
    return apiError(404, 'NOT_FOUND', 'Customer not found.');
  }

  const stats = computeCustomerStats(user);
  const result: AdminCustomer = {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    createdAt: user.createdAt,
    isActive: true,
    orderCount: stats.orderCount,
    totalSpent: stats.totalSpent,
    lastOrderAt: stats.lastOrderAt,
    orders: stats.recentOrders,
    newsletterSubscribed: stats.newsletterSubscribed,
  };

  return json(200, result);
}
