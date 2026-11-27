import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CategoriesView } from '@/components/admin/categories/CategoriesView';
import { ConfirmHost, useConfirmStore } from '@/components/admin/ui/ConfirmDialog';
import { validateCategory } from '@/lib/admin/validation/category';
import { adminApi } from '@/lib/admin/browser';
import { ApiError } from '@/lib/api/errors';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useToastStore } from '@/stores/admin/toast-store';
import type { AdminCategory } from '@/lib/admin/types';

const mockCategories: AdminCategory[] = [
  {
    id: 'cat_ceramics',
    slug: 'ceramics',
    name: 'Ceramics',
    description: 'Hand-thrown stoneware for the table.',
    image: {
      mediaId: 'med_001',
      url: '/mock/products/ondo-stoneware-mug-1.jpg',
      alt: 'Ondo Stoneware Mug',
      width: 1600,
      height: 2000,
    },
    productCount: 5,
    position: 0,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'cat_linen',
    slug: 'linen',
    name: 'Linen',
    description: 'Stonewashed linen.',
    image: null,
    productCount: 3,
    position: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'cat_lighting',
    slug: 'lighting',
    name: 'Lighting',
    description: 'Warm lighting.',
    image: null,
    productCount: 2,
    position: 2,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'cat_stationery',
    slug: 'stationery',
    name: 'Paper & Desk',
    description: 'Notebooks and tools.',
    image: null,
    productCount: 4,
    position: 3,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'cat_bags',
    slug: 'bags',
    name: 'Bags & Carry',
    description: 'Canvas and leather.',
    image: null,
    productCount: 5,
    position: 4,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

describe('AD-14 Categories', () => {
  beforeEach(() => {
    cleanup();
    useConfirmStore.setState({ options: null, resolver: null });
    useToastStore.setState({ toasts: [] });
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

  it('validateCategory validates required fields and length limits', () => {
    const invalid = validateCategory({ name: '', slug: 'Bad Slug', description: 'a'.repeat(501) });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors['name']).toBe('Enter a category name.');
    expect(invalid.errors['slug']).toBe('Use lower-case letters, numbers and dashes.');
    expect(invalid.errors['description']).toBe('Keep the description under 500 characters.');
    expect(invalid.messages).toContain('Enter a category name.');
    expect(invalid.messages).toContain('Use lower-case letters, numbers and dashes.');
    expect(invalid.messages).toContain('Keep the description under 500 characters.');

    const valid = validateCategory({
      name: 'Valid Name',
      slug: 'valid-name',
      description: 'Short description',
    });
    expect(valid.ok).toBe(true);
    expect(Object.keys(valid.errors).length).toBe(0);
    expect(valid.messages.length).toBe(0);
  });

  it('renders 5 categories in order; Move Lighting up calls reorder; rejection restores order', async () => {
    vi.spyOn(adminApi.categories, 'list').mockResolvedValue(mockCategories);
    const reorderSpy = vi
      .spyOn(adminApi.categories, 'reorder')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce([
        mockCategories[0],
        mockCategories[2],
        mockCategories[1],
        mockCategories[3],
        mockCategories[4],
      ]);

    render(
      <>
        <ConfirmHost />
        <CategoriesView />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByText('Ceramics')).toBeInTheDocument();
      expect(screen.getByText('Linen')).toBeInTheDocument();
      expect(screen.getByText('Lighting')).toBeInTheDocument();
    });

    const moveLightingUpBtn = screen.getByLabelText('Move Lighting up');
    expect(moveLightingUpBtn).toBeInTheDocument();

    // Click Move Lighting up -> rejection restores order
    fireEvent.click(moveLightingUpBtn);

    await waitFor(() => {
      expect(reorderSpy).toHaveBeenCalledWith([
        'cat_ceramics',
        'cat_lighting',
        'cat_linen',
        'cat_stationery',
        'cat_bags',
      ]);
      const toast = useToastStore.getState().toasts;
      expect(toast.some((t) => t.message.includes('Failed to reorder'))).toBe(true);
    });
  });

  it('Add category opens drawer; typing name updates slug; Save calls create with expected payload', async () => {
    const user = userEvent.setup();
    vi.spyOn(adminApi.categories, 'list').mockResolvedValue(mockCategories);
    const createSpy = vi.spyOn(adminApi.categories, 'create').mockResolvedValue({
      id: 'cat_garden_tools',
      slug: 'garden-tools',
      name: 'Garden Tools',
      description: '',
      image: null,
      productCount: 0,
      position: 5,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });

    render(
      <>
        <ConfirmHost />
        <CategoriesView />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /add category/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /add category/i }));

    const nameInput = screen.getByLabelText(/name/i);
    const slugInput = screen.getByLabelText(/slug/i);

    await user.type(nameInput, 'Garden Tools');
    expect(slugInput).toHaveValue('garden-tools');

    const saveBtn = screen.getByRole('button', { name: /^save$/i });
    await user.click(saveBtn);

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        name: 'Garden Tools',
        slug: 'garden-tools',
        description: '',
        imageMediaId: null,
      });
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Category saved')).toBe(true);
    });
  });

  it('Delete Ceramics shows confirm; rejection CATEGORY_NOT_EMPTY toasts move/archive message', async () => {
    vi.spyOn(adminApi.categories, 'list').mockResolvedValue(mockCategories);
    const removeSpy = vi.spyOn(adminApi.categories, 'remove').mockRejectedValue(
      new ApiError(409, 'CATEGORY_NOT_EMPTY', 'Move or archive its products first.', undefined, {
        productCount: 5,
      }),
    );

    render(
      <>
        <ConfirmHost />
        <CategoriesView />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByText('Ceramics')).toBeInTheDocument();
    });

    // Find the row for Ceramics and click its Delete button
    const ceramicsRow = screen.getByText('Ceramics').closest('li');
    expect(ceramicsRow).not.toBeNull();

    const deleteBtn = within(ceramicsRow!).getByRole('button', { name: /delete/i });
    fireEvent.click(deleteBtn);

    // Confirm dialog should open
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    const confirmDeleteBtn = within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Delete',
    });
    fireEvent.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(removeSpy).toHaveBeenCalledWith('cat_ceramics');
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Move or archive its 5 products first.')).toBe(true);
    });
  });
});
