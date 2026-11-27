import { HomeContentInputSchema } from '@/lib/admin/schemas';
import type { AdminHomeContent } from '@/lib/admin/types';
import { getDb } from '../db';
import { apiError, json, type MockRequest, type MockResponse, zodFields } from '../http';

function getAdminHome(): AdminHomeContent {
  const db = getDb();
  const heroMedia = db.media.find((m) => m.url === db.home.hero.image.url);
  const editorialMedia = db.media.find((m) => m.url === db.home.editorial.image.url);

  return {
    ...db.home,
    hero: {
      ...db.home.hero,
      image: {
        mediaId: heroMedia?.id || 'med_0001',
        url: db.home.hero.image.url,
        alt: db.home.hero.image.alt,
        width: db.home.hero.image.width,
        height: db.home.hero.image.height,
      },
    },
    editorial: {
      ...db.home.editorial,
      image: {
        mediaId: editorialMedia?.id || 'med_0001',
        url: db.home.editorial.image.url,
        alt: db.home.editorial.image.alt,
        width: db.home.editorial.image.width,
        height: db.home.editorial.image.height,
      },
    },
    updatedAt: db.homeUpdatedAt || '2026-06-01T09:00:00Z',
  };
}

export function getHome(): MockResponse {
  return json(200, getAdminHome());
}

export function updateHome(req: MockRequest): MockResponse {
  const db = getDb();
  const current = getAdminHome();

  const parseResult = HomeContentInputSchema.safeParse(req.body);
  if (!parseResult.success) {
    return apiError(400, 'VALIDATION_FAILED', 'Validation failed.', zodFields(parseResult.error));
  }
  const input = parseResult.data;

  // Stale write check
  if (
    input.expectedUpdatedAt &&
    db.homeUpdatedAt &&
    input.expectedUpdatedAt !== db.homeUpdatedAt
  ) {
    return apiError(
      409,
      'STALE_WRITE',
      'Someone else changed this while you were editing. Review the latest version.',
      null,
      { current },
    );
  }

  // Category slugs check
  for (const slug of input.featuredCategorySlugs) {
    if (!db.categories.items.some((c) => c.slug === slug)) {
      return apiError(400, 'VALIDATION_FAILED', 'Category does not exist.', {
        featuredCategorySlugs: [`Category with slug "${slug}" not found.`],
      });
    }
  }

  // Media check
  const heroMedia = db.media.find((m) => m.id === input.hero.imageMediaId);
  if (!heroMedia) {
    return apiError(400, 'VALIDATION_FAILED', 'Hero media not found.', {
      'hero.imageMediaId': ['Media not found.'],
    });
  }

  const editorialMedia = db.media.find((m) => m.id === input.editorial.imageMediaId);
  if (!editorialMedia) {
    return apiError(400, 'VALIDATION_FAILED', 'Editorial media not found.', {
      'editorial.imageMediaId': ['Media not found.'],
    });
  }

  const now = new Date().toISOString();

  db.home = {
    hero: {
      eyebrow: input.hero.eyebrow,
      headline: input.hero.headline,
      subheadline: input.hero.subheadline,
      image: {
        url: heroMedia.url,
        alt: input.hero.imageAlt,
        width: heroMedia.width,
        height: heroMedia.height,
      },
      cta: input.hero.cta,
    },
    featuredCategorySlugs: input.featuredCategorySlugs,
    editorial: {
      eyebrow: input.editorial.eyebrow,
      headline: input.editorial.headline,
      body: input.editorial.body,
      image: {
        url: editorialMedia.url,
        alt: input.editorial.imageAlt,
        width: editorialMedia.width,
        height: editorialMedia.height,
      },
      cta: input.editorial.cta,
    },
    values: input.values,
  };

  db.homeUpdatedAt = now;
  return json(200, getAdminHome());
}
