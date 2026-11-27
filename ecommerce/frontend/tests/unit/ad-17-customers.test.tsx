import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { CustomersView } from '@/components/admin/customers/CustomersView';
import { CustomerDetailView } from '@/components/admin/customers/CustomerDetailView';
import { statusPill } from '@/lib/admin/status';
import { formatMoney } from '@/lib/format/money';
import { adminApi } from '@/lib/admin/browser';
import { ApiError } from '@/lib/api/errors';
import { useStaffStore } from '@/stores/admin/staff-store';
import type { AdminCustomer, AdminCustomerListItem, AdminCustomerList } from '@/lib/admin/types';

let mockSearchParams = new URLSearchParams();
const mockRouter = {
  replace: vi.fn(),
  push: vi.fn(),
};

vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/admin/customers',
  useSearchParams: () => mockSearchParams,
}));

const mockCustomerListItems: AdminCustomerListItem[] = [
  {
    id: 'cus_001',
    firstName: 'Nadia',
    lastName: 'Rahman',
    email: 'nadia@example.com',
    createdAt: '2026-02-10T10:00:00Z',
    isActive: true,
    orderCount: 3,
    totalSpent: { amount: 8400, currency: 'BDT' },
    lastOrderAt: '2026-11-10T14:00:00Z',
  },
  {
    id: 'cus_002',
    firstName: 'Karim',
    lastName: 'Chowdhury',
    email: 'karim@example.com',
    createdAt: '2026-03-15T12:00:00Z',
    isActive: false,
    orderCount: 1,
    totalSpent: { amount: 1200, currency: 'BDT' },
    lastOrderAt: '2026-03-20T16:00:00Z',
  },
];

const mockCustomerDetail: AdminCustomer = {
  id: 'cus_001',
  firstName: 'Nadia',
  lastName: 'Rahman',
  email: 'nadia@example.com',
  createdAt: '2026-02-10T10:00:00Z',
  isActive: true,
  orderCount: 1,
  totalSpent: { amount: 3200, currency: 'BDT' },
  lastOrderAt: '2026-11-10T14:00:00Z',
  newsletterSubscribed: true,
  orders: [
    {
      number: 'AUR-100101',
      status: 'delivered',
      paymentStatus: 'paid',
      placedAt: '2026-11-10T14:00:00Z',
      customer: {
        id: 'cus_001',
        name: 'Nadia Rahman',
        email: 'nadia@example.com',
      },
      itemCount: 2,
      total: { amount: 3200, currency: 'BDT' },
      paymentMethodLabel: 'Card',
    },
  ],
};

const mockPaginatedCustomers: AdminCustomerList = {
  items: mockCustomerListItems,
  page: 1,
  pageSize: 25,
  totalItems: 2,
  totalPages: 1,
};

describe('AD-17 Customers', () => {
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

  it('statusPill("account", false) returns danger and Disabled', () => {
    const pill = statusPill('account', false);
    expect(pill).toEqual({ variant: 'danger', label: 'Disabled' });

    const activePill = statusPill('account', true);
    expect(activePill).toEqual({ variant: 'success', label: 'Active' });
  });

  it('renders Customers list with link, formatted total spent, and sort select updates URL', async () => {
    vi.spyOn(adminApi.customers, 'list').mockResolvedValue(mockPaginatedCustomers);

    render(<CustomersView />);

    await waitFor(() => {
      expect(screen.getByRole('table')).toBeInTheDocument();
    });

    const table = screen.getByRole('table');
    const customerLink = within(table).getByRole('link', { name: 'Nadia Rahman' });
    expect(customerLink).toHaveAttribute('href', '/admin/customers/cus_001');

    // Total spent shows formatted money
    expect(
      within(table).getByText(formatMoney(mockCustomerListItems[0].totalSpent)),
    ).toBeInTheDocument();

    // Sort select "Highest spend" -> URL sort=spent-desc
    const sortSelect = screen.getByLabelText('Sort customers');
    fireEvent.change(sortSelect, { target: { value: 'spent-desc' } });

    expect(mockRouter.replace).toHaveBeenCalledWith(
      expect.stringContaining('/admin/customers?sort=spent-desc'),
      expect.anything(),
    );
  });

  it('renders Customer detail with heading, Subscribed, order row link, and read-only note', async () => {
    vi.spyOn(adminApi.customers, 'get').mockResolvedValue(mockCustomerDetail);

    render(<CustomerDetailView id="cus_001" />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Nadia Rahman' })).toBeInTheDocument();
    });

    expect(screen.getByText('Subscribed')).toBeInTheDocument();
    expect(
      screen.getByText('Customer details are read-only in this version.'),
    ).toBeInTheDocument();

    // Order row link AUR-100101
    const orderLink = screen.getByRole('link', { name: 'AUR-100101' });
    expect(orderLink).toHaveAttribute('href', '/admin/orders/AUR-100101');
  });

  it('renders "Customer not found." when detail returns 404', async () => {
    vi.spyOn(adminApi.customers, 'get').mockRejectedValue(
      new ApiError(404, 'NOT_FOUND', 'Customer not found.'),
    );

    render(<CustomerDetailView id="cus_nonexistent" />);

    await waitFor(() => {
      expect(screen.getByText('Customer not found.')).toBeInTheDocument();
    });

    expect(screen.getByRole('link', { name: 'Back to customers' })).toHaveAttribute(
      'href',
      '/admin/customers',
    );
  });
});
