import type { ProductListQuery } from '@/lib/api/types';

export type CatalogQuery = Omit<ProductListQuery, 'pageSize'>;

export const CATALOG_PAGE_SIZE = 24;

export const SORT_OPTIONS = [
  { value: 'featured', label: 'Featured' },
  { value: 'newest', label: 'Newest' },
  { value: 'price-asc', label: 'Price: low to high' },
  { value: 'price-desc', label: 'Price: high to low' },
  { value: 'name-asc', label: 'Name: A to Z' },
] as const;

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DIGITS_ONLY_REGEX = /^\d+$/;

type SortValue = (typeof SORT_OPTIONS)[number]['value'];
const VALID_SORTS = new Set<string>(SORT_OPTIONS.map((o) => o.value));
const VALID_COLLECTIONS = new Set(['featured', 'new', 'sale']);

export function parseCatalogQuery(
  input: URLSearchParams | Record<string, string | string[] | undefined>,
): CatalogQuery {
  const query: CatalogQuery = {};

  const getValues = (key: string): string[] => {
    if (input instanceof URLSearchParams) {
      return input.getAll(key);
    }
    const val = input[key];
    if (val === undefined) return [];
    if (Array.isArray(val)) return val;
    return [val];
  };

  const getFirst = (key: string): string | undefined => {
    if (input instanceof URLSearchParams) {
      const v = input.get(key);
      return v !== null ? v : undefined;
    }
    const val = input[key];
    if (Array.isArray(val)) return val[0];
    return val;
  };

  // q: trimmed, max 100 chars, empty -> absent
  const rawQ = getFirst('q');
  if (rawQ !== undefined) {
    const trimmed = rawQ.trim();
    if (trimmed.length > 0) {
      query.q = trimmed.slice(0, 100);
    }
  }

  // category: slug regex
  const rawCat = getFirst('category');
  if (rawCat !== undefined && SLUG_REGEX.test(rawCat)) {
    query.category = rawCat;
  }

  // collection: featured | new | sale
  const rawColl = getFirst('collection');
  if (rawColl !== undefined && VALID_COLLECTIONS.has(rawColl)) {
    query.collection = rawColl as 'featured' | 'new' | 'sale';
  }

  // color: array, dedupe, keep order, drop empty
  const rawColors = getValues('color');
  if (rawColors.length > 0) {
    const seen = new Set<string>();
    const colors: string[] = [];
    for (const c of rawColors) {
      if (c && !seen.has(c)) {
        seen.add(c);
        colors.push(c);
      }
    }
    if (colors.length > 0) {
      query.color = colors;
    }
  }

  // size: array, dedupe, keep order, drop empty
  const rawSizes = getValues('size');
  if (rawSizes.length > 0) {
    const seen = new Set<string>();
    const sizes: string[] = [];
    for (const s of rawSizes) {
      if (s && !seen.has(s)) {
        seen.add(s);
        sizes.push(s);
      }
    }
    if (sizes.length > 0) {
      query.size = sizes;
    }
  }

  // minPrice / maxPrice: non-negative integers (strings of digits only)
  let minPrice: number | undefined;
  let maxPrice: number | undefined;

  const rawMin = getFirst('minPrice');
  if (rawMin !== undefined && DIGITS_ONLY_REGEX.test(rawMin)) {
    minPrice = parseInt(rawMin, 10);
  }

  const rawMax = getFirst('maxPrice');
  if (rawMax !== undefined && DIGITS_ONLY_REGEX.test(rawMax)) {
    maxPrice = parseInt(rawMax, 10);
  }

  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    const temp = minPrice;
    minPrice = maxPrice;
    maxPrice = temp;
  }

  if (minPrice !== undefined) query.minPrice = minPrice;
  if (maxPrice !== undefined) query.maxPrice = maxPrice;

  // inStock: present only when value is 'true'
  const rawInStock = getFirst('inStock');
  if (rawInStock === 'true') {
    query.inStock = true;
  }

  // sort: in SORT_OPTIONS, 'featured' -> absent (default)
  const rawSort = getFirst('sort');
  if (rawSort !== undefined && VALID_SORTS.has(rawSort) && rawSort !== 'featured') {
    query.sort = rawSort as SortValue;
  }

  // page: integer >= 2 kept, otherwise absent
  const rawPage = getFirst('page');
  if (rawPage !== undefined && DIGITS_ONLY_REGEX.test(rawPage)) {
    const pageNum = parseInt(rawPage, 10);
    if (pageNum >= 2) {
      query.page = pageNum;
    }
  }

  return query;
}

const FIXED_KEY_ORDER: (keyof CatalogQuery)[] = [
  'q',
  'category',
  'collection',
  'color',
  'size',
  'minPrice',
  'maxPrice',
  'inStock',
  'sort',
  'page',
];

export function serializeCatalogQuery(q: CatalogQuery): string {
  const parts: string[] = [];

  for (const key of FIXED_KEY_ORDER) {
    const val = q[key];
    if (val === undefined || val === null || val === '') continue;

    if (key === 'color' || key === 'size') {
      const arr = val as string[];
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (item) {
            parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(item)}`);
          }
        }
      }
      continue;
    }

    if (key === 'sort' && val === 'featured') continue;
    if (key === 'page' && (val === 1 || Number(val) < 2)) continue;

    if (typeof val === 'boolean') {
      if (val) {
        parts.push(`${encodeURIComponent(key)}=true`);
      }
      continue;
    }

    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(val))}`);
  }

  return parts.join('&');
}

export function catalogHref(q: CatalogQuery): string {
  const serialized = serializeCatalogQuery(q);
  return serialized ? `/shop?${serialized}` : '/shop';
}

export function withFilter(q: CatalogQuery, patch: Partial<CatalogQuery>): CatalogQuery {
  const merged: CatalogQuery = { ...q };

  for (const [k, v] of Object.entries(patch)) {
    const key = k as keyof CatalogQuery;
    if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) {
      delete merged[key];
    } else {
      (merged as Record<string, unknown>)[key] = v;
    }
  }

  // filters reset paging
  delete merged.page;

  return merged;
}

export function withPage(q: CatalogQuery, page: number): CatalogQuery {
  const next = { ...q };
  if (page >= 2) {
    next.page = page;
  } else {
    delete next.page;
  }
  return next;
}

export function toggleValue(list: string[] | undefined, value: string): string[] {
  if (!list || list.length === 0) {
    return [value];
  }
  if (list.includes(value)) {
    return list.filter((item) => item !== value);
  }
  return [...list, value];
}

export function countActiveFilters(q: CatalogQuery): number {
  let count = 0;
  if (q.category) count++;
  if (q.collection) count++;
  if (q.color) count += q.color.length;
  if (q.size) count += q.size.length;
  if (q.minPrice !== undefined || q.maxPrice !== undefined) count++;
  if (q.inStock) count++;
  return count;
}

export function activeFilterChips(
  q: CatalogQuery,
  format: (minor: number) => string,
): { key: string; label: string; next: CatalogQuery }[] {
  const chips: { key: string; label: string; next: CatalogQuery }[] = [];

  if (q.q) {
    chips.push({
      key: 'q',
      label: `“${q.q}”`,
      next: withFilter(q, { q: undefined }),
    });
  }

  if (q.category) {
    chips.push({
      key: 'category',
      label: q.category,
      next: withFilter(q, { category: undefined }),
    });
  }

  if (q.collection) {
    const collectionLabels: Record<string, string> = {
      sale: 'Sale',
      new: 'New in',
      featured: 'Most loved',
    };
    chips.push({
      key: 'collection',
      label: collectionLabels[q.collection] || q.collection,
      next: withFilter(q, { collection: undefined }),
    });
  }

  if (q.color) {
    for (const c of q.color) {
      chips.push({
        key: `color-${c}`,
        label: c,
        next: withFilter(q, { color: q.color.filter((item) => item !== c) }),
      });
    }
  }

  if (q.size) {
    for (const s of q.size) {
      chips.push({
        key: `size-${s}`,
        label: s,
        next: withFilter(q, { size: q.size.filter((item) => item !== s) }),
      });
    }
  }

  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    let label = '';
    if (q.minPrice !== undefined && q.maxPrice !== undefined) {
      label = `${format(q.minPrice)}–${format(q.maxPrice)}`;
    } else if (q.minPrice !== undefined) {
      label = `From ${format(q.minPrice)}`;
    } else if (q.maxPrice !== undefined) {
      label = `Up to ${format(q.maxPrice)}`;
    }
    chips.push({
      key: 'price',
      label,
      next: withFilter(q, { minPrice: undefined, maxPrice: undefined }),
    });
  }

  if (q.inStock) {
    chips.push({
      key: 'inStock',
      label: 'In stock',
      next: withFilter(q, { inStock: undefined }),
    });
  }

  return chips;
}

export function toProductListQuery(q: CatalogQuery): ProductListQuery {
  return {
    ...q,
    pageSize: CATALOG_PAGE_SIZE,
  };
}

export function catalogTitle(q: CatalogQuery, categoryName?: string): string {
  if (q.q) {
    return 'Search results';
  }
  if (q.category) {
    return categoryName || q.category;
  }
  if (q.collection) {
    if (q.collection === 'sale') return 'Sale';
    if (q.collection === 'new') return 'New in';
    if (q.collection === 'featured') return 'Most loved';
  }
  return 'Shop all';
}
