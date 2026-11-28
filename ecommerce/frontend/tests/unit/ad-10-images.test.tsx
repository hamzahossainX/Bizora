import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { checkFile } from '@/lib/admin/upload-checks';
import { ImageUploader } from '@/components/admin/media/ImageUploader';
import { MediaPicker } from '@/components/admin/media/MediaPicker';
import { ImagesTab } from '@/components/admin/products/ImagesTab';
import { adminApi } from '@/lib/admin/browser';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useMetaStore } from '@/stores/admin/meta-store';
import type { AdminMeta, ImageRef, Media } from '@/lib/admin/types';

const mockMeta: AdminMeta = {
  maxUploadBytes: 5 * 1024 * 1024,
  allowedImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxImagesPerProduct: 12,
  badges: ['new', 'sale', 'bestseller'],
  orderStatusTransitions: {},
  paymentStatusTransitions: {},
};

describe('AD-10: Image uploader, media picker and product images tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStaffStore.setState({
      staff: {
        id: 'staff_001',
        email: 'alice@example.com',
        name: 'Alice',
        role: 'admin',
        lastSignInAt: '2026-01-01T00:00:00Z',
      },
    });
    useMetaStore.setState({
      meta: mockMeta,
      loading: false,
      error: null,
    });
  });

  it('checkFile validates size and MIME type against meta', () => {
    const bigFile = new File([new Uint8Array(6_000_000)], 'big.jpg', { type: 'image/jpeg' });
    expect(checkFile(bigFile, mockMeta)).toBe('This file is larger than 5 MB.');

    const gifFile = new File([new Uint8Array(1000)], 'anim.gif', { type: 'image/gif' });
    expect(checkFile(gifFile, mockMeta)).toBe('Use a JPG, PNG or WebP image.');

    const goodFile = new File([new Uint8Array(1000)], 'small.jpg', { type: 'image/jpeg' });
    expect(checkFile(goodFile, mockMeta)).toBeNull();
  });

  it('ImageUploader handles progress and upload completion', async () => {
    const onUploaded = vi.fn();
    const uploadedMedia: Media = {
      id: 'med_test_1',
      filename: 'sample.jpg',
      sizeBytes: 2048,
      contentType: 'image/jpeg',
      width: 800,
      height: 600,
      url: '/api/store/media/med_test_1.jpg',
      alt: '',
      createdAt: '2026-01-01T00:00:00Z',
      usage: [],
    };

    let progressCb: ((frac: number) => void) | undefined;
    vi.spyOn(adminApi.media, 'upload').mockImplementation((_file, _alt, onProgress) => {
      progressCb = onProgress;
      return new Promise((resolve) => {
        setTimeout(() => {
          if (progressCb) progressCb(0.5);
          setTimeout(() => {
            resolve(uploadedMedia);
          }, 150);
        }, 10);
      });
    });

    const { container } = render(<ImageUploader onUploaded={onUploaded} />);

    const file = new File([new Uint8Array(2048)], 'sample.jpg', { type: 'image/jpeg' });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      const bar = screen.getByRole('progressbar', { name: 'Uploading sample.jpg' });
      expect(bar.getAttribute('aria-valuenow')).toBe('50');
    });

    await waitFor(() => {
      expect(screen.getByText('Uploaded')).toBeDefined();
      expect(onUploaded).toHaveBeenCalledWith(uploadedMedia);
    });
  });

  it('ImagesTab renders images, supports reorder, make main, remove, and alt editing', () => {
    const initialImages: ImageRef[] = [
      {
        mediaId: 'm1',
        url: '/api/store/media/m1.jpg',
        alt: 'First item',
        width: 800,
        height: 1000,
      },
      {
        mediaId: 'm2',
        url: '/api/store/media/m2.jpg',
        alt: 'Second item',
        width: 800,
        height: 1000,
      },
      {
        mediaId: 'm3',
        url: '/api/store/media/m3.jpg',
        alt: 'Third item',
        width: 800,
        height: 1000,
      },
    ];

    const onChange = vi.fn();
    const { rerender } = render(
      <ImagesTab images={initialImages} max={12} disabled={false} onChange={onChange} />,
    );

    expect(screen.getByText('3 of 12 images')).toBeDefined();
    expect(screen.getByText('Main image')).toBeDefined();

    // Move image 2 left -> moves m2 to index 0, m1 to index 1
    const moveLeftBtn = screen.getByRole('button', { name: 'Move image 2 left' });
    fireEvent.click(moveLeftBtn);
    expect(onChange).toHaveBeenCalledWith([initialImages[1], initialImages[0], initialImages[2]]);

    // Re-render with moved state
    const afterMove: ImageRef[] = [initialImages[1]!, initialImages[0]!, initialImages[2]!];
    rerender(<ImagesTab images={afterMove} max={12} disabled={false} onChange={onChange} />);

    const firstAltInput = screen.getByLabelText('Alt text for image 1') as HTMLInputElement;
    expect(firstAltInput.value).toBe('Second item');

    // Make main on image 3 -> moves m3 to front
    const makeMainBtn = screen.getByRole('button', { name: 'Make image 3 main' });
    fireEvent.click(makeMainBtn);
    expect(onChange).toHaveBeenCalledWith([initialImages[2], afterMove[0], afterMove[1]]);

    // Remove image 1
    const removeBtn = screen.getByRole('button', { name: 'Remove image 1' });
    fireEvent.click(removeBtn);
    expect(onChange).toHaveBeenCalledWith([afterMove[1], afterMove[2]]);

    // Edit alt text
    fireEvent.change(firstAltInput, { target: { value: 'Updated description' } });
    expect(onChange).toHaveBeenCalledWith([
      { ...afterMove[0], alt: 'Updated description' },
      afterMove[1],
      afterMove[2],
    ]);
  });

  it('MediaPicker handles selection and enforces max limit', async () => {
    const mediaItems: Media[] = [
      {
        id: 'med_1',
        filename: 'mug_front.jpg',
        sizeBytes: 1024,
        contentType: 'image/jpeg',
        width: 800,
        height: 800,
        url: '/api/store/media/mug_front.jpg',
        alt: 'Mug Front',
        createdAt: '2026-01-01T00:00:00Z',
        usage: [],
      },
      {
        id: 'med_2',
        filename: 'mug_side.jpg',
        sizeBytes: 1024,
        contentType: 'image/jpeg',
        width: 800,
        height: 800,
        url: '/api/store/media/mug_side.jpg',
        alt: 'Mug Side',
        createdAt: '2026-01-01T00:00:00Z',
        usage: [],
      },
    ];

    vi.spyOn(adminApi.media, 'list').mockResolvedValue({
      items: mediaItems,
      totalItems: 2,
      page: 1,
      pageSize: 24,
      totalPages: 1,
    });

    const onChoose = vi.fn();
    const onOpenChange = vi.fn();

    const { rerender } = render(
      <MediaPicker
        open={true}
        onOpenChange={onOpenChange}
        multiple={true}
        max={5}
        onChoose={onChoose}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Select mug_front.jpg')).toBeDefined();
    });

    const cb1 = screen.getByLabelText('Select mug_front.jpg');
    const cb2 = screen.getByLabelText('Select mug_side.jpg');

    fireEvent.click(cb1);
    fireEvent.click(cb2);

    const submitBtn = screen.getByRole('button', { name: 'Add 2 images' });
    expect(submitBtn.hasAttribute('disabled')).toBe(false);

    // Now re-render with max={1}
    rerender(
      <MediaPicker
        open={true}
        onOpenChange={onOpenChange}
        multiple={true}
        max={1}
        onChoose={onChoose}
      />,
    );

    // Still has 2 selected, but max is 1 -> disabled and shows hint
    expect(submitBtn.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('You can add 1 more.')).toBeDefined();
  });
});
