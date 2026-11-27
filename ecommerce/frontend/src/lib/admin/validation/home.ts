import type { AdminHomeContent, HomeContentInput } from '@/lib/admin/types';

export type HomeFormInput = Omit<HomeContentInput, 'expectedUpdatedAt'>;

export function homeToInput(content: AdminHomeContent): HomeFormInput {
  return {
    hero: {
      eyebrow: content.hero.eyebrow,
      headline: content.hero.headline,
      subheadline: content.hero.subheadline,
      imageMediaId: content.hero.image.mediaId,
      imageAlt: content.hero.image.alt,
      cta: {
        label: content.hero.cta.label,
        href: content.hero.cta.href,
      },
    },
    featuredCategorySlugs: [...content.featuredCategorySlugs],
    editorial: {
      eyebrow: content.editorial.eyebrow,
      headline: content.editorial.headline,
      body: [...content.editorial.body],
      imageMediaId: content.editorial.image.mediaId,
      imageAlt: content.editorial.image.alt,
      cta: {
        label: content.editorial.cta.label,
        href: content.editorial.cta.href,
      },
    },
    values: content.values.map((v) => ({
      icon: v.icon as 'truck' | 'leaf' | 'refresh' | 'shield',
      title: v.title,
      body: v.body,
    })),
  };
}

export interface HomeValidationResult {
  ok: boolean;
  errors: Record<string, string>;
  messages: string[];
}

export function validateHome(input: HomeFormInput): HomeValidationResult {
  const errors: Record<string, string> = {};
  const messages: string[] = [];

  const addError = (field: string, msg: string) => {
    errors[field] = msg;
    messages.push(msg);
  };

  // Hero
  if (!input.hero.headline || !input.hero.headline.trim()) {
    addError('hero.headline', 'This field is required.');
  }

  if (!input.hero.cta.label || !input.hero.cta.label.trim()) {
    addError('hero.cta.label', 'This field is required.');
  }

  if (!input.hero.cta.href || !input.hero.cta.href.trim()) {
    addError('hero.cta.href', 'This field is required.');
  } else if (!input.hero.cta.href.startsWith('/')) {
    addError('hero.cta.href', 'Links must start with /.');
  }

  // Categories
  if (!input.featuredCategorySlugs || input.featuredCategorySlugs.length === 0) {
    addError('featuredCategorySlugs', 'Choose at least one category.');
  } else if (input.featuredCategorySlugs.length > 4) {
    addError('featuredCategorySlugs', 'Choose at most 4 categories.');
  }

  // Editorial
  if (!input.editorial.headline || !input.editorial.headline.trim()) {
    addError('editorial.headline', 'This field is required.');
  }

  if (!input.editorial.cta.label || !input.editorial.cta.label.trim()) {
    addError('editorial.cta.label', 'This field is required.');
  }

  if (!input.editorial.cta.href || !input.editorial.cta.href.trim()) {
    addError('editorial.cta.href', 'This field is required.');
  } else if (!input.editorial.cta.href.startsWith('/')) {
    addError('editorial.cta.href', 'Links must start with /.');
  }

  if (!input.editorial.body || input.editorial.body.length === 0) {
    addError('editorial.body', 'This field is required.');
  } else {
    input.editorial.body.forEach((p, idx) => {
      if (!p || !p.trim()) {
        addError(`editorial.body.${idx}`, 'This field is required.');
      }
    });
  }

  // Values
  if (!input.values || input.values.length !== 4) {
    addError('values', 'Keep exactly 4 values.');
  } else {
    input.values.forEach((val, idx) => {
      if (!val.title || !val.title.trim()) {
        addError(`values.${idx}.title`, 'This field is required.');
      }
      if (!val.body || !val.body.trim()) {
        addError(`values.${idx}.body`, 'This field is required.');
      }
    });
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    messages,
  };
}

export function isEqualHome(a: HomeFormInput, b: HomeFormInput): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
