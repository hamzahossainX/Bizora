import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { CommandPalette } from '@/components/admin/shell/CommandPalette';
import { adminApi } from '@/lib/admin/browser';
import { useAdminUiStore } from '@/stores/admin/ui-store';
import { useStaffStore } from '@/stores/admin/staff-store';

const mockPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({
    resolvedTheme: 'light',
    setTheme: vi.fn(),
  }),
}));

const adminStaff = {
  id: 'stf_admin',
  email: 'admin@aurelo.test',
  name: 'Aurelo Admin',
  role: 'admin' as const,
  lastSignInAt: '2026-01-01T00:00:00Z',
};

describe('AD-21 Command Palette', () => {
  beforeEach(() => {
    cleanup();
    mockPush.mockReset();
    useAdminUiStore.setState({ paletteOpen: false });
    useStaffStore.setState({
      staff: adminStaff,
      status: 'signed-in',
    });
    vi.restoreAllMocks();
  });

  it('Ctrl+K opens the dialog with the combobox "Search admin"; Esc closes it', async () => {
    render(<CommandPalette />);

    expect(screen.queryByRole('combobox', { name: 'Search admin' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Search admin' })).toBeInTheDocument();
    });

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('combobox', { name: 'Search admin' })).not.toBeInTheDocument();
    });
  });

  it('Query "inv" → option "Inventory"; Enter → push("/admin/inventory")', async () => {
    render(<CommandPalette />);

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Search admin' })).toBeInTheDocument();
    });

    const input = screen.getByRole('combobox', { name: 'Search admin' });
    fireEvent.change(input, { target: { value: 'inv' } });

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Inventory' })).toBeInTheDocument();
    });

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mockPush).toHaveBeenCalledWith('/admin/inventory');
  });

  it('Query "mug" (after 200 ms) → products.list called with { q: "mug", pageSize: 5 }; option "Ondo Stoneware Mug" → /admin/products/prod_001', async () => {
    const listSpy = vi.spyOn(adminApi.products, 'list').mockResolvedValue({
      items: [
        {
          id: 'prod_001',
          name: 'Ondo Stoneware Mug',
          slug: 'ondo-stoneware-mug',
          subtitle: '',
          category: { id: 'cat_01', slug: 'ceramics', name: 'Ceramics' },
          price: { amount: 3200, currency: 'BDT' },
          compareAtPrice: null,
          image: null,
          badges: [],
          isActive: true,
          stockStatus: 'in_stock',
          totalStock: 10,
          variantCount: 1,
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      totalItems: 1,
      page: 1,
      pageSize: 5,
      totalPages: 1,
    });

    render(<CommandPalette />);

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Search admin' })).toBeInTheDocument();
    });

    const input = screen.getByRole('combobox', { name: 'Search admin' });
    fireEvent.change(input, { target: { value: 'mug' } });

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith({ q: 'mug', pageSize: 5 });
      expect(screen.getByRole('option', { name: 'Ondo Stoneware Mug' })).toBeInTheDocument();
    });

    const mugOption = screen.getByRole('option', { name: 'Ondo Stoneware Mug' });
    fireEvent.click(mugOption);

    expect(mockPush).toHaveBeenCalledWith('/admin/products/prod_001');
  });

  it('Viewer → no "Add product" action', async () => {
    useStaffStore.setState({
      staff: {
        ...adminStaff,
        role: 'viewer',
      },
      status: 'signed-in',
    });

    render(<CommandPalette />);

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Search admin' })).toBeInTheDocument();
    });

    expect(screen.queryByRole('option', { name: 'Add product' })).not.toBeInTheDocument();
  });
});
