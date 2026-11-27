import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ProductEditor } from '@/components/admin/products/ProductEditor';
import { adminApi } from '@/lib/admin/browser';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useToastStore } from '@/stores/admin/toast-store';
import { ApiError } from '@/lib/api/errors';
import { ProductInputSchema } from '@/lib/admin/schemas';
import type { AdminProduct, ProductInput } from '@/lib/admin/types';
import {
  slugify,
  emptyProductInput,
  productToInput,
  validateProduct,
} from '@/lib/admin/validation/product';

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
  usePathname: () => '/admin/products/prod_001',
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
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      setStatus: vi.fn(),
    },
  },
}));

const adminProductFixture: AdminProduct = {
  id: 'prod_001',
  slug: 'ondo-stoneware-mug',
  name: 'Ondo Stoneware Mug',
  subtitle: 'Hand-thrown speckled stoneware',
  categoryId: 'cat_01',
  defaultVariantId: 'var_01',
  description: ['A beautiful mug.'],
  details: [{ label: 'Material', value: 'Stoneware' }],
  badges: ['bestseller'],
  isActive: true,
  position: 1,
  options: [
    {
      name: 'Color',
      values: [
        { label: 'Speckled White', swatch: '#ffffff' },
        { label: 'Matte Black', swatch: '#000000' },
      ],
    },
  ],
  variants: [
    {
      id: 'var_01',
      sku: 'MUG-WHT',
      title: 'Speckled White',
      options: { Color: 'Speckled White' },
      price: { amount: 320000, currency: 'BDT' },
      compareAtPrice: null,
      availableQuantity: 10,
      stockStatus: 'in_stock',
    },
  ],
  images: [
    {
      mediaId: 'med_01',
      url: '/media/mug.jpg',
      alt: 'Mug photo',
      width: 800,
      height: 1000,
    },
  ],
  price: { amount: 320000, currency: 'BDT' },
  compareAtPrice: null,
  stockStatus: 'in_stock',
  storefrontUrl: '/products/ondo-stoneware-mug',
  createdAt: '2026-11-20T00:00:00Z',
  updatedAt: '2026-11-26T10:00:00Z',
};

describe('AD-09: Product Editor — validation and form behavior', () => {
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
  });

  it('slugify transforms strings with & and special characters correctly', () => {
    expect(slugify('Linen & Textiles  Throw!')).toBe('linen-textiles-throw');
  });

  it('validateProduct flags empty product input and compare-at <= price', () => {
    const emptyInput = emptyProductInput('cat_ceramics');
    const result = validateProduct(emptyInput);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors['name']).toBe('Enter a product name.');
      expect(result.errors['slug']).toBe('Use lower-case letters, numbers and dashes.');
      expect(result.errors['variants.0.sku']).toBe('Enter a SKU.');
      expect(result.errors['variants.0.price']).toBe('Enter a price above 0.');
    }

    // Compare-at <= price test
    const compareInput: ProductInput = {
      ...emptyInput,
      name: 'Valid Name',
      slug: 'valid-name',
      variants: [
        {
          id: null,
          sku: 'SKU-01',
          options: {},
          price: { amount: 200, currency: 'BDT' },
          compareAtPrice: { amount: 100, currency: 'BDT' },
          availableQuantity: 5,
        },
      ],
    };
    const compResult = validateProduct(compareInput);
    expect(compResult.ok).toBe(false);
    if (!compResult.ok) {
      expect(compResult.errors['variants.0.compareAtPrice']).toBe(
        'Compare-at price must be higher than the price.',
      );
    }
  });

  it('productToInput round-trips through ProductInputSchema', () => {
    const converted = productToInput(adminProductFixture);
    const parsed = ProductInputSchema.safeParse(converted);
    expect(parsed.success).toBe(true);
  });

  it('Create mode: slug auto-fills until edited manually, validation summary renders, and save calls products.create', async () => {
    // 1. Slug auto-fill behavior
    const { unmount } = render(<ProductEditor mode="create" />);

    const nameInput = screen.getByLabelText('Name');
    const slugInput = screen.getByLabelText('URL slug');

    fireEvent.change(nameInput, { target: { value: 'Clay Cup' } });
    expect(slugInput).toHaveValue('clay-cup');

    // Edit slug by hand to "cup"
    fireEvent.change(slugInput, { target: { value: 'cup' } });
    expect(slugInput).toHaveValue('cup');

    // Change name again -> slug stays "cup"
    fireEvent.change(nameInput, { target: { value: 'Large Clay Cup' } });
    expect(slugInput).toHaveValue('cup');

    // Try saving with missing SKU -> validation summary error
    const saveBtn = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeDefined();
      expect(screen.getByText('Please fix these fields:')).toBeDefined();
      expect(screen.getByRole('link', { name: 'Enter a SKU.' })).toBeDefined();
    });

    unmount();

    // 2. Render with initialInput (valid) -> Save succeeds
    const validInitial: ProductInput = {
      name: 'Ceramic Pitcher',
      slug: 'ceramic-pitcher',
      subtitle: 'Speckled clay pitcher',
      categoryId: 'cat_01',
      description: ['Handmade ceramic pitcher.'],
      details: [{ label: 'Capacity', value: '1.5 L' }],
      badges: ['new'],
      isActive: true,
      options: [],
      variants: [
        {
          id: null,
          sku: 'PIT-01',
          options: {},
          price: { amount: 450000, currency: 'BDT' },
          compareAtPrice: null,
          availableQuantity: 8,
        },
      ],
      images: [],
    };

    vi.mocked(adminApi.products.create).mockResolvedValueOnce({
      ...adminProductFixture,
      id: 'prod_025',
      name: 'Ceramic Pitcher',
      slug: 'ceramic-pitcher',
    });

    render(<ProductEditor mode="create" initialInput={validInitial} />);

    const saveValidBtn = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(saveValidBtn);

    await waitFor(() => {
      expect(adminApi.products.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Ceramic Pitcher',
          slug: 'ceramic-pitcher',
        }),
      );
      expect(mockReplace).toHaveBeenCalledWith('/admin/products/prod_025');
    });
  });

  it('Edit mode: loads product, tracks dirty changes, saves with updatedAt, and handles STALE_WRITE with Load latest', async () => {
    vi.mocked(adminApi.products.get).mockResolvedValueOnce(adminProductFixture);

    render(<ProductEditor mode="edit" id="prod_001" />);

    await waitFor(() => {
      expect(screen.getByLabelText('Name')).toHaveValue('Ondo Stoneware Mug');
      expect(screen.getByLabelText('Subtitle')).toHaveValue('Hand-thrown speckled stoneware');
    });

    // Subtitle change -> "Unsaved changes" bar appears
    const subtitleInput = screen.getByLabelText('Subtitle');
    fireEvent.change(subtitleInput, { target: { value: 'Updated subtitle' } });

    await waitFor(() => {
      expect(screen.getByText('Unsaved changes')).toBeDefined();
    });

    // Save -> STALE_WRITE error from server
    const currentOnServer: AdminProduct = {
      ...adminProductFixture,
      subtitle: 'Server modified subtitle',
      updatedAt: '2026-11-27T12:00:00Z',
    };

    vi.mocked(adminApi.products.update).mockRejectedValueOnce(
      new ApiError(409, 'STALE_WRITE', 'Stale write', undefined, { current: currentOnServer }),
    );

    const saveBtn = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(adminApi.products.update).toHaveBeenCalledWith(
        'prod_001',
        expect.any(Object),
        '2026-11-26T10:00:00Z',
      );
      expect(
        screen.getByText(
          'Someone else changed this while you were editing. Review the latest version.',
        ),
      ).toBeDefined();
    });

    // Click "Load latest"
    const loadLatestBtn = screen.getByRole('button', { name: 'Load latest' });
    fireEvent.click(loadLatestBtn);

    await waitFor(() => {
      expect(screen.getByLabelText('Subtitle')).toHaveValue('Server modified subtitle');
    });

    // Now edit and save successfully
    fireEvent.change(subtitleInput, { target: { value: 'Final subtitle' } });
    vi.mocked(adminApi.products.update).mockResolvedValueOnce({
      ...currentOnServer,
      subtitle: 'Final subtitle',
      updatedAt: '2026-11-27T13:00:00Z',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(adminApi.products.update).toHaveBeenCalledWith(
        'prod_001',
        expect.any(Object),
        '2026-11-27T12:00:00Z',
      );
      expect(useToastStore.getState().toasts[0]?.message).toBe('Saved');
    });
  });

  it('Viewer: every input disabled, no save button', async () => {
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

    vi.mocked(adminApi.products.get).mockResolvedValueOnce(adminProductFixture);

    render(<ProductEditor mode="edit" id="prod_001" />);

    await waitFor(() => {
      expect(screen.getByLabelText('Name')).toBeDisabled();
      expect(screen.getByLabelText('URL slug')).toBeDisabled();
      expect(screen.getByLabelText('Subtitle')).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    });
  });
});
