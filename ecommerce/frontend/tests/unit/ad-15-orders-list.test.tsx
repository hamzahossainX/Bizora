import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OrdersView } from '@/components/admin/orders/OrdersView';
import { adminApi } from '@/lib/admin/browser';
import { useStaffStore } from '@/stores/admin/staff-store';
import type { AdminOrderListItem, AdminOrderList } from '@/lib/admin/types';

// Mock next/navigation
let mockSearchParams = new URLSearchParams();
const mockRouter = {
  replace: vi.fn(),
  push: vi.fn(),
};

vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/admin/orders',
  useSearchParams: () => mockSearchParams,
}));

const mockOrders: AdminOrderListItem[] = [
  {
    number: 'AUR-100142',
    status: 'processing',
    paymentStatus: 'pending',
    placedAt: '2026-11-15T14:30:00Z',
    customer: {
      id: 'cust_01',
      name: 'Sara Khan',
      email: 'sara@example.com',
    },
    itemCount: 2,
    total: { amount: 3200, currency: 'BDT' },
    paymentMethodLabel: 'Cash on delivery',
  },
  {
    number: 'AUR-100143',
    status: 'shipped',
    paymentStatus: 'paid',
    placedAt: '2026-11-16T10:00:00Z',
    customer: {
      id: 'cust_02',
      name: 'Rahim Ahmed',
      email: 'rahim@example.com',
    },
    itemCount: 1,
    total: { amount: 1500, currency: 'BDT' },
    paymentMethodLabel: 'bKash',
  },
  {
    number: 'AUR-100144',
    status: 'delivered',
    paymentStatus: 'paid',
    placedAt: '2026-11-17T11:15:00Z',
    customer: {
      id: 'cust_03',
      name: 'Tanvir Hossain',
      email: 'tanvir@example.com',
    },
    itemCount: 3,
    total: { amount: 5400, currency: 'BDT' },
    paymentMethodLabel: 'Card',
  },
];

const mockPaginatedOrders: AdminOrderList = {
  items: mockOrders,
  page: 1,
  pageSize: 25,
  totalItems: 3,
  totalPages: 1,
};

describe('AD-15 Orders List', () => {
  beforeEach(() => {
    cleanup();
    mockSearchParams = new URLSearchParams();
    mockRouter.replace.mockClear();
    mockRouter.push.mockClear();
    useStaffStore.setState({
      staff: {
        id: 'stf_admin',
        email: 'admin@aurelo.test',
        name: 'Aurelo Admin',
        role: 'admin',
        lastSignInAt: '2026-01-01T00:00:00Z',
      },
      status: 'signed-in',
    });
    vi.restoreAllMocks();
  });

  it('renders mocked list of 3 orders with link and pills within table', async () => {
    vi.spyOn(adminApi.orders, 'list').mockResolvedValue(mockPaginatedOrders);

    render(<OrdersView />);

    await waitFor(() => {
      expect(screen.getByRole('table')).toBeInTheDocument();
    });

    const table = screen.getByRole('table');
    const orderLink = within(table).getByRole('link', { name: 'AUR-100142' });
    expect(orderLink).toHaveAttribute('href', '/admin/orders/AUR-100142');

    // Assert Processing and Payment pending pills within table
    expect(within(table).getByText('Processing')).toBeInTheDocument();
    expect(within(table).getByText('Payment pending')).toBeInTheDocument();
  });

  it('Tab "Shipped" calls router.replace with status=shipped', async () => {
    vi.spyOn(adminApi.orders, 'list').mockResolvedValue(mockPaginatedOrders);

    render(<OrdersView />);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Shipped' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Shipped' }));

    expect(mockRouter.replace).toHaveBeenCalledWith(
      expect.stringContaining('/admin/orders?status=shipped'),
      expect.anything(),
    );
  });

  it('?from=2026-11-01&to=2026-11-30&paymentStatus=paid calls orders.list with those params', async () => {
    mockSearchParams = new URLSearchParams('from=2026-11-01&to=2026-11-30&paymentStatus=paid');
    const listSpy = vi.spyOn(adminApi.orders, 'list').mockResolvedValue(mockPaginatedOrders);

    render(<OrdersView />);

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          from: '2026-11-01',
          to: '2026-11-30',
          paymentStatus: 'paid',
        }),
      );
    });
  });

  it('From 2026-11-30 To 2026-11-01 shows inline error and makes no new call', async () => {
    mockSearchParams = new URLSearchParams('from=2026-11-30&to=2026-11-01');
    const listSpy = vi.spyOn(adminApi.orders, 'list').mockResolvedValue(mockPaginatedOrders);

    render(<OrdersView />);

    await waitFor(() => {
      expect(screen.getByText('The start date must be before the end date.')).toBeInTheDocument();
    });

    expect(listSpy).not.toHaveBeenCalled();
  });

  it('renders "No orders yet." empty state when list is empty without filters', async () => {
    vi.spyOn(adminApi.orders, 'list').mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 25,
      totalItems: 0,
      totalPages: 0,
    });

    render(<OrdersView />);

    await waitFor(() => {
      expect(screen.getByText('No orders yet.')).toBeInTheDocument();
    });
  });
});
