import type { Media, MediaUsage } from '@/lib/admin/types';
import { getDb } from '../db';
import { apiError, json, type MockRequest, type MockResponse, noContent, queryOne } from '../http';
import { imageSize } from './image-size';

export function computeMediaUsage(mediaId: string, mediaUrl: string): MediaUsage[] {
  const db = getDb();
  const usage: MediaUsage[] = [];

  const allProducts = [...db.products, ...db.archivedProducts];
  for (const prod of allProducts) {
    const meta = db.productMeta.get(prod.id);
    const usesMedia =
      meta?.images.some((img) => img.mediaId === mediaId) ||
      prod.images.some((img) => img.url === mediaUrl);
    if (usesMedia) {
      usage.push({ kind: 'product', id: prod.id, label: prod.name });
    }
  }

  for (const cat of db.categories.items) {
    const meta = db.categoryMeta.get(cat.id);
    const usesMedia = meta?.imageMediaId === mediaId || cat.image?.url === mediaUrl;
    if (usesMedia) {
      usage.push({ kind: 'category', id: cat.id, label: cat.name });
    }
  }

  if (db.home) {
    if (db.home.hero?.image?.url === mediaUrl || db.home.editorial?.image?.url === mediaUrl) {
      usage.push({ kind: 'home', id: 'home', label: 'Home page' });
    }
  }

  return usage;
}

export function listMedia(query?: Record<string, string | string[] | undefined>): MockResponse {
  const db = getDb();
  const q = (queryOne(query, 'q') || '').toLowerCase().trim();

  let list = db.media.map((m) => ({
    ...m,
    usage: computeMediaUsage(m.id, m.url),
  }));

  if (q) {
    list = list.filter(
      (m) => m.filename.toLowerCase().includes(q) || m.alt.toLowerCase().includes(q),
    );
  }

  // Newest first
  list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const totalItems = list.length;
  const pageStr = queryOne(query, 'page');
  const pageSizeStr = queryOne(query, 'pageSize');
  const page = pageStr && /^\d+$/.test(pageStr) ? Math.max(1, parseInt(pageStr, 10)) : 1;
  const pageSize =
    pageSizeStr && /^\d+$/.test(pageSizeStr)
      ? Math.min(100, Math.max(1, parseInt(pageSizeStr, 10)))
      : 25;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const offset = (page - 1) * pageSize;
  const items = list.slice(offset, offset + pageSize);

  return json(200, {
    items,
    page,
    pageSize,
    totalItems,
    totalPages,
  });
}

export function uploadMedia(req: MockRequest): MockResponse {
  const db = getDb();
  const file = req.files?.find((f) => f.field === 'file');
  if (!file) {
    return apiError(400, 'VALIDATION_FAILED', 'Validation failed.', {
      file: ['Choose an image to upload.'],
    });
  }

  const maxUploadBytes = 5242880;
  if (file.bytes.length > maxUploadBytes) {
    return apiError(413, 'FILE_TOO_LARGE', 'This file is larger than 5 MB.', null, {
      maxUploadBytes,
    });
  }

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowedTypes.includes(file.contentType)) {
    return apiError(415, 'UNSUPPORTED_FILE_TYPE', 'Use a JPG, PNG or WebP image.', null, {
      allowed: allowedTypes,
    });
  }

  const size = imageSize(file.bytes, file.contentType);
  if (!size) {
    return apiError(400, 'VALIDATION_FAILED', 'Could not read the image size.');
  }

  let maxSeq = 0;
  for (const m of db.media) {
    const match = m.id.match(/^med_(\d+)$/);
    if (match) {
      const s = parseInt(match[1], 10);
      if (s > maxSeq) maxSeq = s;
    }
  }

  const newId = `med_${String(maxSeq + 1).padStart(4, '0')}`;
  const url = `/api/store/media/${newId}`;

  db.mediaBlobs.set(newId, {
    contentType: file.contentType,
    bytes: file.bytes,
  });

  const alt = req.fields?.alt || '';
  const now = new Date().toISOString();

  const newMedia: Media = {
    id: newId,
    url,
    alt,
    width: size.width,
    height: size.height,
    contentType: file.contentType,
    sizeBytes: file.bytes.length,
    filename: file.filename || `${newId}.jpg`,
    createdAt: now,
    usage: [],
  };

  db.media.push(newMedia);
  return json(201, newMedia);
}

export function updateMedia(req: MockRequest, id: string): MockResponse {
  const db = getDb();
  const media = db.media.find((m) => m.id === id);
  if (!media) {
    return apiError(404, 'NOT_FOUND', 'Media not found.');
  }

  const body = req.body as { alt?: string };
  if (body && typeof body.alt === 'string') {
    media.alt = body.alt;
  }

  const usage = computeMediaUsage(media.id, media.url);
  return json(200, { ...media, usage });
}

export function deleteMedia(req: MockRequest, id: string): MockResponse {
  const db = getDb();
  const index = db.media.findIndex((m) => m.id === id);
  if (index < 0) {
    return apiError(404, 'NOT_FOUND', 'Media not found.');
  }

  const media = db.media[index];
  const usage = computeMediaUsage(media.id, media.url);
  if (usage.length > 0) {
    return apiError(409, 'MEDIA_IN_USE', 'This image is used by other items.', null, {
      usage,
    });
  }

  db.media.splice(index, 1);
  db.mediaBlobs.delete(id);
  return noContent();
}
