import { describe, expect, it } from 'vitest';
import { formatMoney } from '@/lib/format/money';
import {
  activeFilterChips,
  catalogHref,
  catalogTitle,
  countActiveFilters,
  parseCatalogQuery,
  serializeCatalogQuery,
  withFilter,
  withPage,
  type CatalogQuery,
} from '@/lib/catalog/query';

describe('SF-18 Catalog URL State Helpers', () => {
  it('parses valid and tolerant URL parameters', () => {
    const params = new URLSearchParams(
      'q=%20mug%20&color=Sand&color=Ink&color=Sand&minPrice=5000&maxPrice=1000&inStock=true&sort=price-asc&page=2&junk=1',
    );
    expect(parseCatalogQuery(params)).toEqual({
      q: 'mug',
      color: ['Sand', 'Ink'],
      minPrice: 1000,
      maxPrice: 5000,
      inStock: true,
      sort: 'price-asc',
      page: 2,
    });
  });

  it('drops invalid values and ignores defaults', () => {
    const invalidParams = new URLSearchParams(
      'sort=cheap&page=0&page=abc&minPrice=-5&minPrice=1.5&category=Bad%20Slug&collection=x&inStock=yes',
    );
    expect(parseCatalogQuery(invalidParams)).toEqual({});

    const defaultParams = new URLSearchParams('sort=featured&page=1');
    expect(parseCatalogQuery(defaultParams)).toEqual({});
  });

  it('serializes queries in fixed key order and handles empty queries', () => {
    expect(serializeCatalogQuery({ sort: 'newest', color: ['Ink'], q: 'lamp' })).toBe(
      'q=lamp&color=Ink&sort=newest',
    );
    expect(serializeCatalogQuery({})).toBe('');
  });

  it('preserves query state across parse/serialize round trip', () => {
    const queries: CatalogQuery[] = [
      {
        q: 'linen',
        category: 'linen',
        collection: 'sale',
        color: ['Oat', 'Ash'],
        minPrice: 5000,
        maxPrice: 20000,
        inStock: true,
        sort: 'price-desc',
        page: 3,
      },
      {
        category: 'ceramics',
        color: ['Sand'],
      },
      {
        collection: 'new',
        sort: 'newest',
      },
    ];

    for (const q of queries) {
      const serialized = serializeCatalogQuery(q);
      const parsed = parseCatalogQuery(new URLSearchParams(serialized));
      expect(parsed).toEqual(q);
    }
  });

  it('withFilter merges, cleans empty values, and resets page', () => {
    expect(withFilter({ category: 'bags', page: 3 }, { color: ['Ink'] })).toEqual({
      category: 'bags',
      color: ['Ink'],
    });

    expect(withFilter({ color: ['Ink'] }, { color: [] })).toEqual({});
  });

  it('counts active filters excluding q, sort and page', () => {
    const count = countActiveFilters({
      q: 'x',
      category: 'bags',
      color: ['A', 'B'],
      minPrice: 1,
      maxPrice: 2,
      inStock: true,
      sort: 'newest',
    });
    expect(count).toBe(5);
  });

  it('generates active filter chips and next state', () => {
    const chips = activeFilterChips(
      { q: 'mug', color: ['Sand'], minPrice: 100000, maxPrice: 500000 },
      (m) => formatMoney({ amount: m, currency: 'BDT' }),
    );

    expect(chips.map((c) => c.label)).toEqual(['“mug”', 'Sand', '৳1,000–৳5,000']);

    const colorChip = chips.find((c) => c.key === 'color-Sand');
    expect(colorChip?.next.color).toBeUndefined();
  });

  it('generates catalogHref and catalogTitle correctly', () => {
    expect(catalogHref({})).toBe('/shop');
    expect(catalogTitle({ collection: 'sale' })).toBe('Sale');
    expect(catalogTitle({ q: 'x', category: 'bags' }, 'Bags & Carry')).toBe('Search results');
  });
});
