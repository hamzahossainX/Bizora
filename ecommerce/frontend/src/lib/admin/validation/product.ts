import type { AdminProduct, ProductInput } from '@/lib/admin/types';

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/&/g, '-')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 140);
}

export function emptyProductInput(categoryId: string = ''): ProductInput {
  return {
    name: '',
    slug: '',
    subtitle: '',
    categoryId,
    description: [],
    details: [],
    badges: [],
    isActive: true,
    options: [],
    variants: [
      {
        id: null,
        sku: '',
        options: {},
        price: { amount: 0, currency: 'BDT' },
        compareAtPrice: null,
        availableQuantity: 0,
      },
    ],
    images: [],
  };
}

export function productToInput(p: AdminProduct): ProductInput {
  return {
    name: p.name,
    slug: p.slug,
    subtitle: p.subtitle,
    categoryId: p.categoryId,
    description: [...p.description],
    details: p.details.map((d) => ({ label: d.label, value: d.value })),
    badges: [...p.badges],
    isActive: p.isActive,
    options: p.options.map((opt) => ({
      name: opt.name,
      values: opt.values.map((v) => ({
        label: v.label,
        swatch: v.swatch,
      })),
    })),
    variants: p.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      options: { ...v.options },
      price: { ...v.price },
      compareAtPrice: v.compareAtPrice ? { ...v.compareAtPrice } : null,
      availableQuantity: v.availableQuantity,
    })),
    images: p.images.map((img) => ({
      mediaId: img.mediaId,
      alt: img.alt,
    })),
  };
}

export interface ValidationResult {
  ok: boolean;
  errors: Record<string, string>;
}

export function validateProduct(input: ProductInput): ValidationResult {
  const errors: Record<string, string> = {};

  if (!input.name || !input.name.trim()) {
    errors['name'] = 'Enter a product name.';
  }

  const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  if (!input.slug || !slugRegex.test(input.slug) || input.slug.length > 140) {
    errors['slug'] = 'Use lower-case letters, numbers and dashes.';
  }

  if (!input.categoryId) {
    errors['categoryId'] = 'Choose a category.';
  }

  for (let i = 0; i < input.description.length; i++) {
    if (!input.description[i].trim()) {
      errors[`description.${i}`] = 'Remove empty paragraphs.';
    }
  }

  for (let i = 0; i < input.details.length; i++) {
    const d = input.details[i];
    if (!d.label.trim() || !d.value.trim()) {
      errors[`details.${i}`] = 'Fill in both label and value.';
    }
  }

  if (input.images.length > 12) {
    errors['images'] = 'Use at most 12 images.';
  }

  const seenSkus = new Set<string>();
  for (let i = 0; i < input.variants.length; i++) {
    const v = input.variants[i];
    const skuKey = `variants.${i}.sku`;
    if (!v.sku || !v.sku.trim()) {
      errors[skuKey] = 'Enter a SKU.';
    } else {
      const lower = v.sku.toLowerCase().trim();
      if (seenSkus.has(lower)) {
        errors[skuKey] = 'Each SKU must be unique.';
      }
      seenSkus.add(lower);
    }

    if (v.price.amount <= 0) {
      errors[`variants.${i}.price`] = 'Enter a price above 0.';
    }

    if (v.compareAtPrice && v.compareAtPrice.amount <= v.price.amount) {
      errors[`variants.${i}.compareAtPrice`] =
        'Compare-at price must be higher than the price.';
    }

    if (v.availableQuantity < 0) {
      errors[`variants.${i}.availableQuantity`] = "Stock can't be negative.";
    }
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
  };
}

export function isEqualInput(a: ProductInput, b: ProductInput): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function toMinor(taka: number): number {
  return Math.round(taka * 100);
}

export function toMajor(minor: number): number {
  return minor / 100;
}
