'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Container } from '@/components/ui/Container';
import { Button } from '@/components/ui/Button';
import ProductGrid from '@/components/product/ProductGrid';
import FilterPanel from './FilterPanel';
import FilterSheet from './FilterSheet';
import SortSelect from './SortSelect';
import ActiveFilters from './ActiveFilters';
import Pagination from './Pagination';
import { formatMoney } from '@/lib/format/money';
import {
  activeFilterChips,
  catalogHref,
  catalogTitle,
  countActiveFilters,
  withPage,
  type CatalogQuery,
} from '@/lib/catalog/query';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import type { Category, ProductList } from '@/lib/api/types';
import { cn } from '@/lib/cn';
import { track } from '@/lib/analytics/tracker';

export default function CatalogView({
  query,
  list,
  categories,
}: {
  query: CatalogQuery;
  list: ProductList;
  categories: Category[];
}) {
  const router = useRouter();
  const reduced = usePrefersReducedMotion();
  const [isPending, startTransition] = React.useTransition();
  const [filterSheetOpen, setFilterSheetOpen] = React.useState(false);
  const gridHeadingRef = React.useRef<HTMLHeadingElement>(null);
  const [liveAnnouncement, setLiveAnnouncement] = React.useState('');
  const isFirstRender = React.useRef(true);

  React.useEffect(() => {
    if (query.q) track({ type: 'search', query: query.q });
    else if (query.category) track({ type: 'category_view', categorySlug: query.category });
  }, [query.q, query.category]);

  React.useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setLiveAnnouncement(`${list.totalItems} products`);
  }, [list.totalItems]);

  const activeCategory = categories.find((c) => c.slug === query.category);
  const categoryName = activeCategory?.name;
  const title = catalogTitle(query, categoryName);
  const activeCount = countActiveFilters(query);

  const navigate = (next: CatalogQuery, opts?: { scrollToGrid?: boolean }) => {
    startTransition(() => {
      router.replace(catalogHref(next), { scroll: false });
    });
    if (opts?.scrollToGrid && gridHeadingRef.current) {
      gridHeadingRef.current.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
    }
  };

  const currency = list.items[0]?.price.currency ?? 'BDT';
  const rawChips = activeFilterChips(query, (minor) => formatMoney({ amount: minor, currency }));
  const chips = rawChips.map((chip) =>
    chip.key === 'category' && categoryName ? { ...chip, label: categoryName } : chip,
  );

  return (
    <Container className="py-8 lg:py-12">
      <div className="space-y-3 pb-8 border-b border-border">
        <h1 ref={gridHeadingRef} className="font-display text-display-lg text-fg">
          {title}
        </h1>
        {query.q && (
          <p className="text-body-lg text-fg-muted">
            “{query.q}” — {list.totalItems} results
          </p>
        )}
        {activeCategory?.description && !query.q && (
          <p className="text-body-lg text-fg-muted max-w-2xl">{activeCategory.description}</p>
        )}
        <p id="result-count" className="text-body-sm text-fg-muted">
          {list.totalItems} products
        </p>
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {liveAnnouncement}
        </div>
      </div>

      <div className="py-6 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div className="lg:hidden">
            <Button
              variant="secondary"
              onClick={() => setFilterSheetOpen(true)}
              className="text-body-sm"
            >
              {activeCount > 0 ? `Filters (${activeCount})` : 'Filters'}
            </Button>
          </div>
          <div className="ml-auto">
            <SortSelect query={query} onChange={navigate} />
          </div>
        </div>
        <ActiveFilters
          chips={chips}
          onRemove={navigate}
          onClearAll={() => navigate({ q: query.q })}
        />
      </div>

      <div className="lg:flex lg:gap-12 mt-4">
        <aside className="hidden lg:block lg:w-64 lg:shrink-0">
          <FilterPanel
            query={query}
            facets={list.facets}
            categories={categories}
            onChange={navigate}
          />
        </aside>
        <div
          aria-busy={isPending}
          className={cn('lg:flex-1 min-w-0', isPending && 'opacity-60 transition-opacity')}
        >
          {list.items.length > 0 ? (
            <>
              <ProductGrid products={list.items} animateLayout columns="catalog" />
              <Pagination
                page={list.page}
                totalPages={list.totalPages}
                hrefFor={(p) => catalogHref(withPage(query, p))}
              />
            </>
          ) : (
            <div className="py-16 text-center space-y-4">
              {query.q ? (
                <>
                  <p className="text-display-sm font-display text-fg">
                    No results for “{query.q}”.
                  </p>
                  <p className="text-body text-fg-muted">
                    Check the spelling or try a broader word.
                  </p>
                  <Button asChild variant="primary" className="mt-4">
                    <Link href="/shop">Browse all products</Link>
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-display-sm font-display text-fg">
                    No products match these filters.
                  </p>
                  <Button variant="primary" onClick={() => navigate({})} className="mt-4">
                    Clear all filters
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <FilterSheet
        open={filterSheetOpen}
        onOpenChange={setFilterSheetOpen}
        query={query}
        facets={list.facets}
        categories={categories}
        totalItems={list.totalItems}
        onChange={navigate}
      />
    </Container>
  );
}
