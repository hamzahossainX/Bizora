'use client';

import * as React from 'react';
import QuantityStepper from '@/components/cart/QuantityStepper';
import { Button } from '@/components/ui/Button';
import { useCartStore } from '@/stores/cart-store';
import { flyToCart } from '@/lib/motion/fly-to-cart';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import { maxQuantity } from '@/lib/product/variants';
import { toUserMessage } from '@/lib/api/errors';
import type { Money, Product, Variant } from '@/lib/api/types';

export interface AddToCartProps {
  product: Product;
  variant: Variant | null;
  maxPerLine: number;
  currencyFormat: (m: Money) => string;
}

export default function AddToCart({
  product,
  variant,
  maxPerLine,
  currencyFormat,
}: AddToCartProps) {
  const reduced = usePrefersReducedMotion();
  const [prevVariantId, setPrevVariantId] = React.useState(variant?.id);
  const [quantity, setQuantity] = React.useState(1);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (variant?.id !== prevVariantId) {
    setPrevVariantId(variant?.id);
    setQuantity(1);
    setError(null);
  }

  const isSoldOut = !variant || variant.availableQuantity === 0;
  const maxAvailable = variant ? Math.max(1, maxQuantity(variant, maxPerLine)) : 1;

  const handleAddToCart = async () => {
    if (!variant || isSoldOut || pending) return;

    const source = document.querySelector('[data-gallery-main]') as HTMLElement | null;
    setPending(true);
    setError(null);

    const flight = flyToCart(source, { reduced });

    try {
      const variantTitle = variant.title ? ` (${variant.title})` : '';
      const res = await useCartStore.getState().addItem({
        variantId: variant.id,
        quantity,
        name: `${product.name}${variantTitle}`,
      });

      if (res.ok) {
        if (!reduced) {
          await flight;
        }
        useCartStore.getState().openDrawer();
      } else {
        const msg = toUserMessage(res.error);
        setError(msg);
        const errObj = res.error as unknown as { code?: string; details?: { available?: number } };
        if (errObj.code === 'INSUFFICIENT_STOCK' && errObj.details?.available !== undefined) {
          setQuantity(errObj.details.available);
        }
      }
    } catch (err: unknown) {
      setError(toUserMessage(err));
      const errObj = err as { code?: string; details?: { available?: number } };
      if (errObj.code === 'INSUFFICIENT_STOCK' && errObj.details?.available !== undefined) {
        setQuantity(errObj.details.available);
      }
    } finally {
      setPending(false);
    }
  };

  let buttonLabel = 'Add to cart';
  if (isSoldOut) {
    buttonLabel = 'Sold out';
  } else if (pending) {
    buttonLabel = 'Adding…';
  } else if (variant) {
    const totalAmount = variant.price.amount * quantity;
    buttonLabel = `Add to cart — ${currencyFormat({
      amount: totalAmount,
      currency: variant.price.currency,
    })}`;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <QuantityStepper
          value={quantity}
          max={maxAvailable}
          onChange={setQuantity}
          label={product.name}
          disabled={isSoldOut}
        />
      </div>

      <div>
        <Button
          id="pdp-add-to-cart"
          size="lg"
          className="w-full"
          disabled={isSoldOut || pending}
          loading={pending}
          onClick={handleAddToCart}
        >
          {buttonLabel}
        </Button>
        {error && (
          <p role="alert" className="text-small text-danger mt-2">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
