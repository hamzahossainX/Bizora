import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ProductsView } from '@/components/admin/products/ProductsView';
import { adminApi } from '@/lib/admin/browser';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useToastStore } from '@/stores/admin/toast-store';
import { AdminProductListItemSchema } from '@/lib/admin/schemas';
import type { AdminProductList, AdminProductListItem } from '@/lib/admin/types';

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
  usePathname: () => '/admin/products',
  useSearchParams: () => currentSearchParams,
}));

vi.mock('@/lib/admin/browser', () => ({
  adminApi: {
    categories: {
      list: vi.fn().mockResolvedValue([
        { id: 'cat_01', name: 'Kitchen & Dining', slug: 'kitchen' },
        { id: 'cat_02', name: 'Living', slug: 'living' },
      ]),
    },
    products: {
      list: vi.fn(),
      setStatus: vi.fn(),
    },
  },
}));

const mockItems: AdminProductListItem[] = [
  {
    id: 'prod_001',
    slug: 'ondo-stoneware-mug',
    name: 'Ondo Stoneware Mug',
    subtitle: 'Hand-thrown speckled stoneware',
    category: { id: 'cat_01', name: 'Kitchen & Dining', slug: 'kitchen' },
    price: { amount: 320000, currency: 'BDT' },
    compareAtPrice: null,
    image: null,
    badges: [],
    isActive: true,
    stockStatus: 'in_stock',
    totalStock: 15,
    variantCount: 1,
    updatedAt: '2026-11-26T10:00:00Z',
  },
  {
    id: 'prod_002',
    slug: 'linen-table-runner',
    name: 'Linen Table Runner',
    subtitle: 'Woven Belgian flax',
    category: { id: 'cat_01', name: 'Kitchen & Dining', slug: 'kitchen' },
    price: { amount: 450000, currency: 'BDT' },
    compareAtPrice: { amount: 500000, currency: 'BDT' },
    image: null,
    badges: ['sale'],
    isActive: false,
    stockStatus: 'low_stock',
    totalStock: 3,
    variantCount: 2,
    updatedAt: '2026-11-25T10:00:00Z',
  },
  {
    id: 'prod_003',
    slug: 'brass-oil-burner',
    name: 'Brass Oil Burner',
    subtitle: 'Solid turned brass',
    category: { id: 'cat_02', name: 'Living', slug: 'living' },
    price: { amount: 890000, currency: 'BDT' },
    compareAtPrice: null,
    image: null,
    badges: ['new'],
    isActive: true,
    stockStatus: 'out_of_stock',
    totalStock: 0,
    variantCount: 1,
    updatedAt: '2026-11-24T10:00:00Z',
  },
];

const mockPage: AdminProductList = {
  items: mockItems,
  totalItems: 3,
  totalPages: 1,
  page: 1,
  pageSize: 25,
};

describe('AD-08: Admin Products List', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearchParams = new URLSearchParams();
    useToastStore.setState({ toasts: [] });
    useStaffStore.setState({
      staff: {
        id: 'stf_01',
        email: 'admin@aurelo.test',
        name: 'Rahim Admin',
        role: 'admin',
        lastSignInAt: null,
      },
      status: 'signed-in',
    });

    for (const item of mockItems) {
      expect(AdminProductListItemSchema.safeParse(item).success).toBe(true);
    }

    vi.mocked(adminApi.products.list).mockResolvedValue(mockPage);
  });

  it('renders heading "Products", and "Add product" link for admin; absent for viewer', async () => {
    const { unmount } = render(<ProductsView />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Products' })).toBeDefined();
      const addLink = screen.getByRole('link', { name: 'Add product' });
      expect(addLink).toHaveAttribute('href', '/admin/products/new');
    });

    unmount();

    useStaffStore.setState({
      staff: {
        id: 'stf_02',
        email: 'viewer@aurelo.test',
        name: 'Karim Viewer',
        role: 'viewer',
        lastSignInAt: null,
      },
      status: 'signed-in',
    });

    render(<ProductsView />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Products' })).toBeDefined();
      expect(screen.queryByRole('link', { name: 'Add product' })).toBeNull();
    });
  });

  it('renders 3 rows with links to product detail and status pills scoped to table', async () => {
    render(<ProductsView />);

    await waitFor(() => {
      const mugLink = screen.getByRole('link', { name: 'Ondo Stoneware Mug' });
      expect(mugLink).toHaveAttribute('href', '/admin/products/prod_001');
    });

    const table = screen.getByRole('table');
    expect(table).toBeDefined();

    // Assert Active and Archived within table (not toolbar select)
    expect(within(table).getAllByText('Active').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('Archived').length).toBeGreaterThan(0);
  });

  it('calls products.list with query params when URL has ?status=archived&q=mug', async () => {
    currentSearchParams = new URLSearchParams('status=archived&q=mug');

    render(<ProductsView />);

    await waitFor(() => {
      expect(adminApi.products.list).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'archived',
          q: 'mug',
        }),
      );
    });
  });

  it('choosing Status "Archived" replaces URL with ?status=archived', async () => {
    render(<ProductsView />);

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Status' })).toBeDefined();
    });

    const statusSelect = screen.getByRole('combobox', { name: 'Status' });
    fireEvent.change(statusSelect, { target: { value: 'archived' } });

    expect(mockReplace).toHaveBeenCalledWith('/admin/products?status=archived', {
      scroll: false,
    });
  });

  it('row menu Archive calls setStatus and triggers toast', async () => {
    vi.mocked(adminApi.products.setStatus).mockResolvedValueOnce({
      ...mockItems[0],
      categoryId: 'cat_01',
      defaultVariantId: 'var_01',
      isActive: false,
      description: [],
      details: [],
      position: 1,
      options: [],
      variants: [],
      images: [],
      storefrontUrl: '/products/ondo-stoneware-mug',
      createdAt: '2026-11-20T00:00:00Z',
    });

    render(<ProductsView />);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'More actions' }).length).toBe(3);
    });

    // Open first row menu
    const moreActions = screen.getAllByRole('button', { name: 'More actions' })[0];
    fireEvent.pointerDown(moreActions, { button: 0, ctrlKey: false });
    fireEvent.click(moreActions);

    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: 'Archive' })).toBeDefined();
    });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }));

    await waitFor(() => {
      expect(adminApi.products.setStatus).toHaveBeenCalledWith(
        'prod_001',
        false,
        '2026-11-26T10:00:00Z',
      );
      expect(useToastStore.getState().toasts[0]?.message).toBe('Product archived');
    });
  });

  it('bulk selection of 2 rows and Archive calls setStatus twice', async () => {
    vi.mocked(adminApi.products.setStatus).mockResolvedValue({
      ...mockItems[0],
      categoryId: 'cat_01',
      defaultVariantId: 'var_01',
      isActive: false,
      description: [],
      details: [],
      position: 1,
      options: [],
      variants: [],
      images: [],
      storefrontUrl: '/products/x',
      createdAt: '2026-11-20T00:00:00Z',
    });

    render(<ProductsView />);

    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: 'Select Ondo Stoneware Mug' })).toBeDefined();
    });

    const cb1 = screen.getByRole('checkbox', { name: 'Select Ondo Stoneware Mug' });
    const cb2 = screen.getByRole('checkbox', { name: 'Select Linen Table Runner' });

    fireEvent.click(cb1);
    fireEvent.click(cb2);

    await waitFor(() => {
      expect(screen.getByText('2 selected')).toBeDefined();
    });

    const bulkArchiveBtn = screen.getByRole('button', { name: 'Archive' });
    fireEvent.click(bulkArchiveBtn);

    await waitFor(() => {
      expect(adminApi.products.setStatus).toHaveBeenCalledTimes(2);
    });
  });

  it('shows empty state "No products yet." with no filters, and "Nothing matches these filters." with Clear filters when q is set', async () => {
    vi.mocked(adminApi.products.list).mockResolvedValueOnce({
      items: [],
      totalItems: 0,
      totalPages: 1,
      page: 1,
      pageSize: 25,
    });

    const { unmount } = render(<ProductsView />);

    await waitFor(() => {
      expect(screen.getByText('No products yet.')).toBeDefined();
    });

    unmount();

    currentSearchParams = new URLSearchParams('q=nonexistent');
    vi.mocked(adminApi.products.list).mockResolvedValueOnce({
      items: [],
      totalItems: 0,
      totalPages: 1,
      page: 1,
      pageSize: 25,
    });

    render(<ProductsView />);

    await waitFor(() => {
      expect(screen.getByText('Nothing matches these filters.')).toBeDefined();
      expect(screen.getByRole('button', { name: 'Clear filters' })).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(mockReplace).toHaveBeenCalledWith('/admin/products');
  });
});
