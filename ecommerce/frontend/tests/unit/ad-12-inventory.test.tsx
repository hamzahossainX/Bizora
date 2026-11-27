import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InventoryView } from '@/components/admin/inventory/InventoryView';
import { adminApi } from '@/lib/admin/browser';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useToastStore } from '@/stores/admin/toast-store';
import type { InventoryList, InventoryRow } from '@/lib/admin/types';

// Mock next/navigation
const mockSearchParams = new URLSearchParams();
const mockRouter = {
  replace: vi.fn(),
  push: vi.fn(),
};

vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/admin/inventory',
  useSearchParams: () => mockSearchParams,
}));

const mockRows: InventoryRow[] = [
  {
    variantId: 'var_1',
    productId: 'prod_1',
    productName: 'Ondo Mug',
    productSlug: 'ondo-mug',
    sku: 'AUR-001-WHT',
    variantTitle: 'White',
    image: null,
    availableQuantity: 3,
    stockStatus: 'low_stock',
    updatedAt: '2026-01-01T12:00:00Z',
  },
  {
    variantId: 'var_2',
    productId: 'prod_1',
    productName: 'Ondo Mug',
    productSlug: 'ondo-mug',
    sku: 'AUR-001-BLK',
    variantTitle: 'Black',
    image: null,
    availableQuantity: 10,
    stockStatus: 'in_stock',
    updatedAt: '2026-01-01T12:00:00Z',
  },
  {
    variantId: 'var_3',
    productId: 'prod_2',
    productName: 'Linen Pillow',
    productSlug: 'linen-pillow',
    sku: 'AUR-002-OAT',
    variantTitle: 'Oat',
    image: null,
    availableQuantity: 0,
    stockStatus: 'out_of_stock',
    updatedAt: '2026-01-01T12:00:00Z',
  },
];

const mockListResult: InventoryList = {
  items: mockRows,
  totalItems: 3,
  page: 1,
  pageSize: 25,
  totalPages: 1,
};

describe('AD-12: Admin Inventory View', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
    useStaffStore.setState({
      staff: {
        id: 'staff_001',
        email: 'alice@example.com',
        name: 'Alice',
        role: 'admin',
        lastSignInAt: '2026-01-01T00:00:00Z',
      },
    });

    vi.spyOn(adminApi.inventory, 'list').mockResolvedValue(mockListResult);
    vi.spyOn(adminApi.inventory, 'adjust').mockResolvedValue([
      {
        ...mockRows[0]!,
        availableQuantity: 4,
        stockStatus: 'low_stock',
      },
    ]);
  });

  it('+1 increments quantity, displays changes bar, and saves successfully', async () => {
    render(<InventoryView />);

    await waitFor(() => {
      expect(screen.getByLabelText('Stock for Ondo Mug White')).toBeDefined();
    });

    const input = screen.getByLabelText('Stock for Ondo Mug White') as HTMLInputElement;
    expect(input.value).toBe('3');

    // Click +1
    const plusBtn = screen.getByLabelText('Increase stock for Ondo Mug White');
    fireEvent.click(plusBtn);

    expect(input.value).toBe('4');
    expect(screen.getByText('1 change')).toBeDefined();

    // Save changes
    const saveBtn = screen.getByRole('button', { name: 'Save changes' });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(adminApi.inventory.adjust).toHaveBeenCalledWith([
        { variantId: 'var_1', availableQuantity: 4 },
      ]);
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Stock updated')).toBe(true);
    });
  });

  it('clamps negative input to 0 and rejects decimal inputs', async () => {
    const user = userEvent.setup();
    render(<InventoryView />);

    await waitFor(() => {
      expect(screen.getByLabelText('Stock for Ondo Mug White')).toBeDefined();
    });

    const input = screen.getByLabelText('Stock for Ondo Mug White') as HTMLInputElement;

    // Typing -2 is clamped to 0
    fireEvent.change(input, { target: { value: '-2' } });
    expect(input.value).toBe('0');

    // Typing 2.5 is rejected (value remains 0)
    fireEvent.change(input, { target: { value: '2.5' } });
    expect(input.value).toBe('0');
  });

  it('Discard button restores original quantity and hides bar', async () => {
    render(<InventoryView />);

    await waitFor(() => {
      expect(screen.getByLabelText('Stock for Ondo Mug White')).toBeDefined();
    });

    const input = screen.getByLabelText('Stock for Ondo Mug White') as HTMLInputElement;
    const plusBtn = screen.getByLabelText('Increase stock for Ondo Mug White');

    fireEvent.click(plusBtn);
    expect(input.value).toBe('4');
    expect(screen.getByText('1 change')).toBeDefined();

    const discardBtn = screen.getByRole('button', { name: 'Discard' });
    fireEvent.click(discardBtn);

    expect(input.value).toBe('3');
    expect(screen.queryByText('1 change')).toBeNull();
  });

  it('passes stock filter from query params to inventory.list', async () => {
    mockSearchParams.set('stock', 'out_of_stock');
    render(<InventoryView />);

    await waitFor(() => {
      expect(adminApi.inventory.list).toHaveBeenCalledWith(
        expect.objectContaining({ stock: 'out_of_stock' }),
      );
    });
    mockSearchParams.delete('stock');
  });

  it('renders plain text and no quantity input for viewer role', async () => {
    useStaffStore.setState({
      staff: {
        id: 'staff_002',
        email: 'viewer@example.com',
        name: 'Bob',
        role: 'viewer',
        lastSignInAt: '2026-01-01T00:00:00Z',
      },
    });

    render(<InventoryView />);

    await waitFor(() => {
      expect(screen.getAllByText('Ondo Mug').length).toBeGreaterThan(0);
    });

    expect(screen.queryByLabelText('Stock for Ondo Mug White')).toBeNull();
    expect(screen.getByText('3')).toBeDefined();
  });
});
