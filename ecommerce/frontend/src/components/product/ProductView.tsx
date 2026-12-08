'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Truck, Banknote, ShieldCheck } from 'lucide-react';
import ProductGallery from './ProductGallery';
import VariantPicker from './VariantPicker';
import StockBadge from './StockBadge';
import ProductDetails from './ProductDetails';
import AddToCart from './AddToCart';
import StickyAddToCart from './StickyAddToCart';
import { Price } from '@/components/ui/Price';
import { Badge } from '@/components/ui/Badge';
import { formatMoney } from '@/lib/format/money';
import { findVariant, initialSelection, type Selection } from '@/lib/product/variants';
import type { Product, StoreConfig } from '@/lib/api/types';
import { track } from '@/lib/analytics/tracker';

export interface ProductViewProps {
  product: Product;
  store: StoreConfig;
  children?: React.ReactNode;
}

export default function ProductView({ product, store, children }: ProductViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  React.useEffect(() => {
    track({ type: 'product_view', productSlug: product.slug });
  }, [product.slug]);

  const [selection, setSelection] = React.useState<Selection>(() =>
    initialSelection(product, searchParams.get('variant')),
  );

  const selectedVariant =
    findVariant(product, selection) ??
    product.variants.find((v) => v.id === product.defaultVariantId) ??
    product.variants[0];

  const handleSelectionChange = (next: Selection) => {
    setSelection(next);
    const variant = findVariant(product, next);
    if (variant) {
      router.replace(`?variant=${variant.id}`, { scroll: false });
    }
  };

  const isOutOfStock = selectedVariant.stockStatus === 'out_of_stock';
  const orderedBadges: { label: string; variant: 'neutral' | 'accent' | 'danger' }[] = [];
  if (product.badges.includes('new')) {
    orderedBadges.push({ label: 'New', variant: 'neutral' });
  }
  if (product.badges.includes('sale')) {
    orderedBadges.push({ label: 'Sale', variant: 'accent' });
  }
  if (product.badges.includes('bestseller')) {
    orderedBadges.push({ label: 'Bestseller', variant: 'neutral' });
  }
  if (isOutOfStock) {
    orderedBadges.push({ label: 'Sold out', variant: 'danger' });
  }

  const freeThreshold = store.freeShippingThreshold
    ? formatMoney(store.freeShippingThreshold)
    : null;

  return (
    <div className="lg:grid lg:grid-cols-12 lg:gap-12">
      <div className="lg:col-span-7">
        <ProductGallery images={product.images} productName={product.name} />
      </div>

      <div className="lg:col-span-5 lg:sticky lg:top-24 self-start mt-8 lg:mt-0 space-y-6">
        {orderedBadges.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {orderedBadges.map((b) => (
              <Badge key={b.label} variant={b.variant}>
                {b.label}
              </Badge>
            ))}
          </div>
        )}

        <div className="space-y-2">
          <h1 className="font-display text-display-md text-fg">{product.name}</h1>
          {product.subtitle && <p className="text-body-lg text-fg-muted">{product.subtitle}</p>}
        </div>

        <div>
          <Price
            formatted={formatMoney(selectedVariant.price)}
            compareAtFormatted={
              selectedVariant.compareAtPrice ? formatMoney(selectedVariant.compareAtPrice) : null
            }
            size="lg"
          />
        </div>

        <VariantPicker product={product} selection={selection} onChange={handleSelectionChange} />

        <StockBadge status={selectedVariant.stockStatus} />

        <AddToCart
          product={product}
          variant={selectedVariant}
          maxPerLine={store.maxQuantityPerLine}
          currencyFormat={formatMoney}
        />
        {children}

        {/* Delivery & Cash on Delivery Highlights */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-y border-border py-4 my-2 text-caption">
          <div className="flex items-center gap-2.5 text-fg">
            <Truck size={18} className="text-accent shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold text-fg">Fast Delivery</p>
              <p className="text-fg-muted">2–3 days in Dhaka</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 text-fg">
            <Banknote size={18} className="text-accent shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold text-fg">Cash on Delivery</p>
              <p className="text-fg-muted">Pay at doorstep</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 text-fg">
            <ShieldCheck size={18} className="text-accent shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold text-fg">Easy Returns</p>
              <p className="text-fg-muted">7-day replacement</p>
            </div>
          </div>
        </div>

        {freeThreshold && (
          <p className="text-body-sm text-fg-muted border-t border-border pt-4">
            Free standard delivery over {freeThreshold}.
          </p>
        )}

        <ProductDetails product={product} store={store} />
      </div>

      <StickyAddToCart product={product} variant={selectedVariant} />
    </div>
  );
}
