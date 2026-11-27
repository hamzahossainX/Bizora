import type { CategoryInput } from '@/lib/admin/types';

export function emptyCategoryInput(): CategoryInput {
  return {
    name: '',
    slug: '',
    description: '',
    imageMediaId: null,
  };
}

export interface CategoryValidationResult {
  ok: boolean;
  errors: Record<string, string>;
  messages: string[];
}

export function validateCategory(input: Partial<CategoryInput>): CategoryValidationResult {
  const errors: Record<string, string> = {};
  const messages: string[] = [];

  if (!input.name || !input.name.trim()) {
    errors['name'] = 'Enter a category name.';
    messages.push('Enter a category name.');
  }

  const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  if (!input.slug || !slugRegex.test(input.slug) || input.slug.length > 100) {
    errors['slug'] = 'Use lower-case letters, numbers and dashes.';
    messages.push('Use lower-case letters, numbers and dashes.');
  }

  if (input.description && input.description.length > 500) {
    errors['description'] = 'Keep the description under 500 characters.';
    messages.push('Keep the description under 500 characters.');
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    messages,
  };
}
