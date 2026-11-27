import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { DashboardView } from '@/components/admin/dashboard/DashboardView';
import { adminApi } from '@/lib/admin/browser';
import { ApiError } from '@/lib/api/errors';
import { DashboardSchema } from '@/lib/admin/schemas';
import type { Dashboard } from '@/lib/admin/types';

const mockPush = vi.fn();
const mockReplace = vi.fn();
let currentSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => '/admin',
  useSearchParams: () => currentSearchParams,
}));

vi.mock('@/lib/admin/browser', () => ({
  adminApi: {
    dashboard: {
      get: vi.fn(),
    },
  },
}));

const fixture: Dashboard = {
  range: '30d',
  from: '2026-10-28T00:00:00Z',
  to: '2026-11-27T00:00:00Z',
  revenue: { amount: 1290000, currency: 'BDT' },
  orderCount: 42,
  averageOrderValue: { amount: 30714, currency: 'BDT' },
  newCustomers: 18,
  lowStockCount: 2,
  outOfStockCount: 1,
  series: [
    { date: '2026-11-20T00:00:00Z', revenue: { amount: 100000, currency: 'BDT' }, orders: 3 },
    { date: '2026-11-21T00:00:00Z', revenue: { amount: 200000, currency: 'BDT' }, orders: 5 },
    { date: '2026-11-22T00:00:00Z', revenue: { amount: 150000, currency: 'BDT' }, orders: 4 },
    { date: '2026-11-23T00:00:00Z', revenue: { amount: 180000, currency: 'BDT' }, orders: 6 },
    { date: '2026-11-24T00:00:00Z', revenue: { amount: 220000, currency: 'BDT' }, orders: 7 },
    { date: '2026-11-25T00:00:00Z', revenue: { amount: 190000, currency: 'BDT' }, orders: 5 },
    { date: '2026-11-26T00:00:00Z', revenue: { amount: 250000, currency: 'BDT' }, orders: 12 },
  ],
  topProducts: [
    {
      productId: 'prod_01',
      slug: 'linen-shirt',
      name: 'Linen Shirt',
      image: null,
      unitsSold: 25,
      revenue: { amount: 625000, currency: 'BDT' },
    },
  ],
  recentOrders: [
    {
      number: 'AUR-090036',
      status: 'placed',
      paymentStatus: 'paid',
      placedAt: '2026-11-26T10:00:00Z',
      customer: {
        id: 'cust_01',
        name: 'Tanvir Hossain',
        email: 'tanvir@test.com',
      },
      itemCount: 2,
      total: { amount: 450000, currency: 'BDT' },
      paymentMethodLabel: 'bKash',
    },
  ],
  lowStock: [
    {
      variantId: 'var_01',
      productId: 'prod_01',
      productName: 'Linen Shirt',
      productSlug: 'linen-shirt',
      sku: 'AUR-01-WHT-M',
      variantTitle: 'White / M',
      image: null,
      availableQuantity: 2,
      stockStatus: 'low_stock',
      updatedAt: '2026-11-26T10:00:00Z',
    },
  ],
};

describe('AD-07: Admin Dashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearchParams = new URLSearchParams();
    // Validate schema
    expect(DashboardSchema.safeParse(fixture).success).toBe(true);
    vi.mocked(adminApi.dashboard.get).mockResolvedValue(fixture);
  });

  it('renders heading "Dashboard" and key figures inside role="group" aria-label="Key figures"', async () => {
    render(<DashboardView />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeDefined();
    });

    const keyFigures = screen.getByRole('group', { name: 'Key figures' });
    expect(keyFigures).toBeDefined();

    expect(within(keyFigures).getByText('Revenue')).toBeDefined();
    expect(within(keyFigures).getByText('Orders')).toBeDefined();
    expect(within(keyFigures).getByText('Average order')).toBeDefined();
    expect(within(keyFigures).getByText('New customers')).toBeDefined();
    expect(within(keyFigures).getByText('৳12,900')).toBeDefined();
  });

  it('handles date range radio group, default 30 days, replaces URL on click and fetches range from URL', async () => {
    currentSearchParams = new URLSearchParams('range=7d');

    render(<DashboardView />);

    await waitFor(() => {
      expect(adminApi.dashboard.get).toHaveBeenCalledWith('7d');
    });

    // 7 days should be checked
    const radio7d = screen.getByRole('radio', { name: '7 days' });
    expect(radio7d).toHaveAttribute('aria-checked', 'true');

    // Click 30 days
    const radio30d = screen.getByRole('radio', { name: '30 days' });
    expect(radio30d).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(radio30d);
    expect(mockReplace).toHaveBeenCalledWith('/admin?range=30d', { scroll: false });
  });

  it('renders stock banner when lowStockCount + outOfStockCount > 0, and omits it when 0', async () => {
    const { unmount } = render(<DashboardView />);

    await waitFor(() => {
      expect(
        screen.getByText('3 variants are low or out of stock.'),
      ).toBeDefined();
    });

    unmount();

    // Absent when both 0
    vi.mocked(adminApi.dashboard.get).mockResolvedValueOnce({
      ...fixture,
      lowStockCount: 0,
      outOfStockCount: 0,
    });

    render(<DashboardView />);

    await waitFor(() => {
      expect(screen.queryByText(/variants are low or out of stock/i)).toBeNull();
    });
  });

  it('renders recent orders with link to order detail', async () => {
    render(<DashboardView />);

    await waitFor(() => {
      const orderLink = screen.getByRole('link', { name: 'AUR-090036' });
      expect(orderLink).toHaveAttribute('href', '/admin/orders/AUR-090036');
    });
  });

  it('renders low stock items with links to product variants tab', async () => {
    render(<DashboardView />);

    await waitFor(() => {
      const variantLink = screen.getByRole('link', { name: /Linen Shirt · White \/ M/i });
      expect(variantLink).toHaveAttribute('href', '/admin/products/prod_01?tab=variants');
    });
  });

  it('shows empty states for top products and low stock when empty', async () => {
    vi.mocked(adminApi.dashboard.get).mockResolvedValueOnce({
      ...fixture,
      topProducts: [],
      lowStock: [],
      lowStockCount: 0,
      outOfStockCount: 0,
    });

    render(<DashboardView />);

    await waitFor(() => {
      expect(screen.getByText('No sales in this period.')).toBeDefined();
      expect(screen.getByText('Everything is well stocked.')).toBeDefined();
    });
  });

  it('displays alert on API error with Try again button that re-fetches data', async () => {
    vi.mocked(adminApi.dashboard.get).mockRejectedValueOnce(
      new ApiError(500, 'SERVER_ERROR', 'Server error occurred'),
    );

    render(<DashboardView />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeDefined();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined();
    });

    vi.mocked(adminApi.dashboard.get).mockResolvedValueOnce(fixture);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(adminApi.dashboard.get).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeDefined();
    });
  });
});
