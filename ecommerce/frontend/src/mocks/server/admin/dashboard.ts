import type { AdminOrderListItem, Dashboard, InventoryRow } from '@/lib/admin/types';
import { getDb } from '../db';
import { apiError, json, type MockResponse, queryOne } from '../http';

export function getDashboard(query?: Record<string, string | string[] | undefined>): MockResponse {
  const rangeParam = queryOne(query, 'range') || '30d';
  if (rangeParam !== '7d' && rangeParam !== '30d' && rangeParam !== '90d') {
    return apiError(400, 'VALIDATION_FAILED', 'Invalid range parameter.');
  }
  const range = rangeParam as '7d' | '30d' | '90d';
  const numDays = range === '7d' ? 7 : range === '30d' ? 30 : 90;

  const dhakaFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' });
  const toDateStr = dhakaFormatter.format(new Date());

  // Anchor date at noon in Asia/Dhaka
  const anchor = new Date(`${toDateStr}T12:00:00+06:00`);
  const series: { date: string; revenue: { amount: number; currency: 'BDT' }; orders: number }[] =
    [];
  const dateToSeriesIndex = new Map<string, number>();

  for (let i = numDays - 1; i >= 0; i--) {
    const d = new Date(anchor.getTime() - i * 86400000);
    const dateStr = dhakaFormatter.format(d);
    dateToSeriesIndex.set(dateStr, series.length);
    series.push({
      date: dateStr,
      revenue: { amount: 0, currency: 'BDT' },
      orders: 0,
    });
  }

  const fromDateStr = series[0].date;
  const db = getDb();

  const allOrders = [...db.orders, ...db.demoOrders];
  let totalRevenue = 0;
  let totalOrderCount = 0;

  const productSales = new Map<
    string,
    { productId: string; slug: string; name: string; unitsSold: number; revenueAmount: number }
  >();

  for (const order of allOrders) {
    const orderDate = dhakaFormatter.format(new Date(order.placedAt));
    if (orderDate >= fromDateStr && orderDate <= toDateStr) {
      if (order.status !== 'cancelled') {
        totalRevenue += order.total.amount;
        totalOrderCount++;

        const seriesIdx = dateToSeriesIndex.get(orderDate);
        if (seriesIdx !== undefined) {
          series[seriesIdx].revenue.amount += order.total.amount;
          series[seriesIdx].orders++;
        }

        for (const line of order.lines) {
          const prod = db.products.find((p) => p.slug === line.productSlug);
          const prodId = prod?.id || line.productSlug;
          const existing = productSales.get(prodId) || {
            productId: prodId,
            slug: line.productSlug,
            name: line.productName,
            unitsSold: 0,
            revenueAmount: 0,
          };
          existing.unitsSold += line.quantity;
          existing.revenueAmount += line.lineTotal.amount;
          productSales.set(prodId, existing);
        }
      }
    }
  }

  const topProducts = Array.from(productSales.values())
    .sort((a, b) => b.revenueAmount - a.revenueAmount)
    .slice(0, 5)
    .map((ps) => {
      const prod = db.products.find((p) => p.id === ps.productId);
      const meta = db.productMeta.get(ps.productId);
      let image = null;
      if (prod?.images && prod.images.length > 0) {
        const firstImg = prod.images[0];
        const mediaId = meta?.images[0]?.mediaId || 'med_0001';
        image = {
          mediaId,
          url: firstImg.url,
          alt: firstImg.alt,
          width: firstImg.width,
          height: firstImg.height,
        };
      }
      return {
        productId: ps.productId,
        slug: ps.slug,
        name: ps.name,
        image,
        unitsSold: ps.unitsSold,
        revenue: { amount: ps.revenueAmount, currency: 'BDT' as const },
      };
    });

  // newCustomers
  const allUsers = [...db.users, ...db.demoCustomers];
  let newCustomers = 0;
  for (const u of allUsers) {
    const userDate = dhakaFormatter.format(new Date(u.createdAt));
    if (userDate >= fromDateStr && userDate <= toDateStr) {
      newCustomers++;
    }
  }

  // Stock counts in active products
  let lowStockCount = 0;
  let outOfStockCount = 0;
  const lowStockRows: InventoryRow[] = [];

  for (const p of db.products) {
    const meta = db.productMeta.get(p.id);
    for (const v of p.variants) {
      if (v.stockStatus === 'low_stock') lowStockCount++;
      if (v.stockStatus === 'out_of_stock') outOfStockCount++;

      if (v.availableQuantity <= 5) {
        let image = null;
        if (p.images.length > 0) {
          const firstImg = p.images[0];
          image = {
            mediaId: meta?.images[0]?.mediaId || 'med_0001',
            url: firstImg.url,
            alt: firstImg.alt,
            width: firstImg.width,
            height: firstImg.height,
          };
        }
        lowStockRows.push({
          variantId: v.id,
          productId: p.id,
          productName: p.name,
          productSlug: p.slug,
          sku: v.sku,
          variantTitle: v.title,
          image,
          availableQuantity: v.availableQuantity,
          stockStatus: v.stockStatus,
          updatedAt: meta?.updatedAt || '2026-06-01T09:00:00Z',
        });
      }
    }
  }

  lowStockRows.sort((a, b) => a.availableQuantity - b.availableQuantity);
  const lowStock = lowStockRows.slice(0, 8);

  // Recent orders (newest 5)
  const recentOrdersRaw = [...allOrders].sort(
    (a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime(),
  );
  const recentOrders: AdminOrderListItem[] = recentOrdersRaw.slice(0, 5).map((o) => ({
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
  }));

  const averageOrderValue =
    totalOrderCount > 0
      ? { amount: Math.round(totalRevenue / totalOrderCount), currency: 'BDT' as const }
      : { amount: 0, currency: 'BDT' as const };

  const dashboard: Dashboard = {
    range,
    from: fromDateStr,
    to: toDateStr,
    revenue: { amount: totalRevenue, currency: 'BDT' },
    orderCount: totalOrderCount,
    averageOrderValue,
    newCustomers,
    lowStockCount,
    outOfStockCount,
    series,
    topProducts,
    recentOrders,
    lowStock,
  };

  return json(200, dashboard);
}
