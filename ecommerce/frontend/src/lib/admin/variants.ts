import type { OptionInput, VariantInput } from '@/lib/admin/types';

export interface OptionLike {
  name: string;
  values: Array<string | { label: string; swatch?: string | null }>;
}

/**
 * Cartesian product of options. First option is outermost.
 * Empty options array returns `[{}]`.
 */
export function combinations(options: OptionLike[]): Record<string, string>[] {
  if (options.length === 0) {
    return [{}];
  }

  // Filter out options that have no values
  const validOptions = options.filter((opt) => opt.values.length > 0);
  if (validOptions.length === 0) {
    return [{}];
  }

  let result: Record<string, string>[] = [{}];

  for (const opt of validOptions) {
    const next: Record<string, string>[] = [];
    const valLabels = opt.values.map((v) => (typeof v === 'string' ? v : v.label));

    for (const currentCombo of result) {
      for (const val of valLabels) {
        next.push({
          ...currentCombo,
          [opt.name]: val,
        });
      }
    }
    result = next;
  }

  return result;
}

/**
 * Returns AUR-<productNumber>-<first 3 letters of each value, uppercase, joined by '-'>
 */
export function autoSku(productNumber: string, combo: Record<string, string>): string {
  const cleanNum = productNumber.replace(/^prod_/, '') || 'NEW';
  const parts = Object.values(combo).map((val) =>
    val
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 3)
      .toUpperCase(),
  );

  if (parts.length === 0) {
    return `AUR-${cleanNum}`;
  }

  return `AUR-${cleanNum}-${parts.join('-')}`;
}

/**
 * Formats a combo into a human-readable title like "Oat / King" or "Default".
 */
export function variantTitle(
  combo: Record<string, string>,
  options?: Array<{ name: string }>,
): string {
  const keys = options && options.length > 0 ? options.map((o) => o.name) : Object.keys(combo);
  const vals = keys.map((k) => combo[k]).filter((v): v is string => Boolean(v));

  if (vals.length === 0) {
    return 'Default';
  }

  return vals.join(' / ');
}

function isSameCombo(a: Record<string, string>, b: Record<string, string>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

/**
 * Regenerates the variant list from options and current variants.
 * Keeps matching existing variants, initializes new ones, and tracks removed.
 */
export function regenerateVariants(
  options: OptionInput[],
  current: VariantInput[],
  productNumber: string,
): { variants: VariantInput[]; removed: VariantInput[] } {
  const combos = combinations(options);

  const variants: VariantInput[] = combos.map((combo) => {
    const existing = current.find((v) => isSameCombo(v.options, combo));
    if (existing) {
      return {
        ...existing,
        options: combo,
      };
    }

    return {
      sku: autoSku(productNumber, combo),
      options: combo,
      price: current[0]?.price
        ? { amount: current[0].price.amount, currency: current[0].price.currency }
        : { amount: 0, currency: 'BDT' },
      compareAtPrice: current[0]?.compareAtPrice
        ? { amount: current[0].compareAtPrice.amount, currency: current[0].compareAtPrice.currency }
        : null,
      availableQuantity: 0,
    };
  });

  const removed = current.filter((v) => !combos.some((c) => isSameCombo(v.options, c)));

  return { variants, removed };
}
