import * as React from 'react';
import ProductGrid from '@/components/product/ProductGrid';
import type { ProductSummary } from '@/lib/api/types';

export interface RelatedProductsProps {
  products: ProductSummary[];
}

export default function RelatedProducts({ products }: RelatedProductsProps) {
  if (!products || products.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="related-title" className="py-24 border-t border-border mt-16">
      <h2 id="related-title" className="font-display text-display-md text-fg mb-8">
        You may also like
      </h2>
      <ProductGrid products={products} columns="home" />
    </section>
  );
}
