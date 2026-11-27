import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MediaLibraryView } from '@/components/admin/media/MediaLibraryView';
import { ConfirmHost, useConfirmStore } from '@/components/admin/ui/ConfirmDialog';
import { adminApi } from '@/lib/admin/browser';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useToastStore } from '@/stores/admin/toast-store';
import type { Media, MediaList } from '@/lib/admin/types';

// Mock next/navigation
const mockSearchParams = new URLSearchParams();
const mockRouter = {
  replace: vi.fn(),
  push: vi.fn(),
};

vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/admin/media',
  useSearchParams: () => mockSearchParams,
}));

const mockMedia1: Media = {
  id: 'med_001',
  filename: 'ondo-stoneware-mug-1.jpg',
  sizeBytes: 184320, // 180 KB
  contentType: 'image/jpeg',
  width: 1600,
  height: 2000,
  url: '/api/store/media/ondo-stoneware-mug-1.jpg',
  alt: 'Ondo Stoneware Mug in Speckled White',
  createdAt: '2026-01-01T12:00:00Z',
  usage: [
    {
      kind: 'product',
      id: 'prod_001',
      label: 'Ondo Stoneware Mug',
    },
  ],
};

const mockMedia2: Media = {
  id: 'med_002',
  filename: 'unused-photo.jpg',
  sizeBytes: 92160,
  contentType: 'image/jpeg',
  width: 800,
  height: 800,
  url: '/api/store/media/unused-photo.jpg',
  alt: 'Unused photo',
  createdAt: '2026-01-02T12:00:00Z',
  usage: [],
};

const mockMediaList: MediaList = {
  items: [mockMedia1, mockMedia2],
  totalItems: 2,
  page: 1,
  pageSize: 24,
  totalPages: 1,
};

describe('AD-13: Admin Media Library', () => {
  beforeEach(() => {
    cleanup();
    useConfirmStore.setState({ isOpen: false, options: null, resolver: null });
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

    vi.spyOn(adminApi.media, 'list').mockResolvedValue(mockMediaList);
    vi.spyOn(adminApi.media, 'update').mockImplementation(async (id, alt) => {
      return { ...mockMedia1, id, alt };
    });
    vi.spyOn(adminApi.media, 'remove').mockResolvedValue();
  });

  it('renders grid with 2 media cards, dimensions, and usage', async () => {
    render(
      <>
        <ConfirmHost />
        <MediaLibraryView />
      </>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Open ondo-stoneware-mug-1.jpg' }),
      ).toBeDefined();
    });

    expect(screen.getByText('1600 × 2000')).toBeDefined();
    expect(screen.getByText('Used in 1 place')).toBeDefined();
    expect(screen.getByText('Not used')).toBeDefined();
  });

  it('opens used media: Delete is disabled with reason text, product link points to images tab', async () => {
    render(
      <>
        <ConfirmHost />
        <MediaLibraryView />
      </>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Open ondo-stoneware-mug-1.jpg' }),
      ).toBeDefined();
    });

    // Click used card
    fireEvent.click(
      screen.getByRole('button', { name: 'Open ondo-stoneware-mug-1.jpg' }),
    );

    await waitFor(() => {
      expect(screen.getByText('Remove it from everything that uses it first.')).toBeDefined();
    });

    const deleteBtn = screen.getByRole('button', { name: 'Delete' });
    expect(deleteBtn.hasAttribute('disabled')).toBe(true);

    const productLink = screen.getByRole('link', { name: 'Ondo Stoneware Mug' });
    expect(productLink.getAttribute('href')).toBe('/admin/products/prod_001?tab=images');
  });

  it('opens unused media: Delete calls confirm and remove, toasts Image deleted', async () => {
    render(
      <>
        <ConfirmHost />
        <MediaLibraryView />
      </>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Open unused-photo.jpg' }),
      ).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Open unused-photo.jpg' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Delete' })).toBeDefined();
    });

    const deleteBtn = screen.getByRole('button', { name: 'Delete' });
    expect(deleteBtn.hasAttribute('disabled')).toBe(false);

    fireEvent.click(deleteBtn);

    // Confirm dialog opens
    const confirmDialog = await screen.findByRole('dialog', { name: 'Delete this image?' });
    const confirmDeleteBtn = within(confirmDialog).getByRole('button', { name: 'Delete' });
    fireEvent.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(adminApi.media.remove).toHaveBeenCalledWith('med_002');
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Image deleted')).toBe(true);
    });
  });

  it('edits alt text and saves via media.update', async () => {
    const user = userEvent.setup();
    render(
      <>
        <ConfirmHost />
        <MediaLibraryView />
      </>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Open ondo-stoneware-mug-1.jpg' }),
      ).toBeDefined();
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Open ondo-stoneware-mug-1.jpg' }),
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Alt text')).toBeDefined();
    });

    const altInput = screen.getByLabelText('Alt text');
    await user.clear(altInput);
    await user.type(altInput, 'New alt');

    const saveAltBtn = screen.getByRole('button', { name: 'Save alt text' });
    fireEvent.click(saveAltBtn);

    await waitFor(() => {
      expect(adminApi.media.update).toHaveBeenCalledWith('med_001', 'New alt');
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Alt text saved')).toBe(true);
    });
  });

  it('shows empty state and opens upload area when list is empty', async () => {
    vi.spyOn(adminApi.media, 'list').mockResolvedValue({
      items: [],
      totalItems: 0,
      page: 1,
      pageSize: 24,
      totalPages: 1,
    });

    render(
      <>
        <ConfirmHost />
        <MediaLibraryView />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByText('No images yet.')).toBeDefined();
      expect(screen.getByText('Upload Images')).toBeDefined();
    });
  });
});
