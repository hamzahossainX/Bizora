import type { Product, Variant } from '@/lib/api/types';

export type Selection = Record<string, string>;

export function selectionOf(variant: Variant): Selection {
  return { ...variant.options };
}

export function initialSelection(product: Product, variantId?: string | null): Selection {
  let target: Variant | undefined;
  if (variantId) {
    target = product.variants.find((v) => v.id === variantId);
  }
  if (!target) {
    target =
      product.variants.find((v) => v.id === product.defaultVariantId) ?? product.variants[0];
  }
  return target ? selectionOf(target) : {};
}

export function findVariant(product: Product, selection: Selection): Variant | null {
  const optionNames = product.options.map((o) => o.name);
  for (const name of optionNames) {
    if (selection[name] === undefined) return null;
  }
  return (
    product.variants.find((v) => {
      const vKeys = Object.keys(v.options);
      if (vKeys.length !== optionNames.length) return false;
      return vKeys.every((k) => v.options[k] === selection[k]);
    }) ?? null
  );
}

export function isValueAvailable(
  product: Product,
  selection: Selection,
  optionName: string,
  value: string,
): boolean {
  const candidate = findVariant(product, { ...selection, [optionName]: value });
  return Boolean(candidate && candidate.availableQuantity > 0);
}

export function selectValue(
  product: Product,
  selection: Selection,
  optionName: string,
  value: string,
): Selection {
  const directSelection = { ...selection, [optionName]: value };
  const directVariant = findVariant(product, directSelection);
  if (directVariant) {
    return directSelection;
  }

  const matching = product.variants.filter((v) => v.options[optionName] === value);
  if (matching.length === 0) {
    return directSelection;
  }

  const available = matching.find((v) => v.availableQuantity > 0);
  const chosen = available ?? matching[0];
  return selectionOf(chosen);
}

export function maxQuantity(variant: Variant, maxPerLine: number): number {
  return Math.max(0, Math.min(variant.availableQuantity, maxPerLine));
}
