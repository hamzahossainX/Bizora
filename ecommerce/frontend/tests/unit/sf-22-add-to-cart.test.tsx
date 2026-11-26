import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import * as React from 'react';
import productsFixture from '@/mocks/fixtures/products.json';
import type { Cart, Product } from '@/lib/api/types';
import { ApiError } from '@/lib/api/errors';
import { formatMoney } from '@/lib/format/money';
import { useCartStore } from '@/stores/cart-store';
import AddToCart from '@/components/product/AddToCart';
import RelatedProducts from '@/components/product/RelatedProducts';
import { productJsonLd, serializeJsonLd } from '@/lib/product/json-ld';

const addItemMock = vi.fn();

vi.mock('@/lib/api/browser', () => ({
  browserApi: {
    cart: {
      get: vi.fn(),
      addItem: (...args: unknown[]) => addItemMock(...args),
      updateLine: vi.fn(),
      removeLine: vi.fn(),
    },
  },
}));

const flyToCartMock = vi.fn(async (..._args: unknown[]) => {});
vi.mock('@/lib/motion/fly-to-cart', () => ({
  flyToCart: (source?: HTMLElement | null, opts?: unknown) => flyToCartMock(source, opts),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/products/ondo-stoneware-mug',
}));

const products = productsFixture.items as unknown as Product[];
const mug = products.find((p) => p.slug === 'ondo-stoneware-mug')!;
const teapot = products.find((p) => p.slug === 'ember-teapot')!;

const mockCart: Cart = {
  id: 'cart_1',
  itemCount: 2,
  lines: [
    {
      id: 'line_1',
      variantId: 'var_ondo-stoneware-mug_sand',
      productSlug: mug.slug,
      productName: mug.name,
      variantTitle: 'Sand',
      image: { url: '/mock/1.jpg', alt: 'mug', width: 800, height: 1000 },
      unitPrice: { amount: 145000, currency: 'BDT' },
      compareAtUnitPrice: null,
      quantity: 2,
      lineTotal: { amount: 290000, currency: 'BDT' },
      maxQuantity: 10,
      stockStatus: 'in_stock',
    },
  ],
  subtotal: { amount: 290000, currency: 'BDT' },
  freeShippingRemaining: null,
  updatedAt: null,
};

describe('SF-22: Product detail page — add to cart, sticky bar, related products, SEO', () => {
  beforeEach(() => {
    useCartStore.getState().reset();
    addItemMock.mockReset();
    flyToCartMock.mockClear();
  });

  it('AddToCart for mug default variant handles quantity increase, click, flyToCart, and drawer opening', async () => {
    addItemMock.mockResolvedValue(mockCart);

    const defaultVariant = mug.variants.find((v) => v.id === mug.defaultVariantId)!;
    render(
      <AddToCart
        product={mug}
        variant={defaultVariant}
        maxPerLine={10}
        currencyFormat={formatMoney}
      />,
    );

    const addBtn = screen.getByRole('button', { name: 'Add to cart — ৳1,450' });
    expect(addBtn).toBeInTheDocument();

    const increaseBtn = screen.getByRole('button', { name: 'Increase quantity' });
    fireEvent.click(increaseBtn);

    expect(screen.getByRole('button', { name: 'Add to cart — ৳2,900' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add to cart — ৳2,900' }));

    await waitFor(() => {
      expect(addItemMock).toHaveBeenCalledWith({
        variantId: 'var_ondo-stoneware-mug_sand',
        quantity: 2,
      });
      expect(flyToCartMock).toHaveBeenCalled();
      expect(useCartStore.getState().drawerOpen).toBe(true);
    });
  });

  it('addItem rejecting with INSUFFICIENT_STOCK shows alert and updates quantity', async () => {
    const error = new ApiError(409, 'INSUFFICIENT_STOCK', 'Not enough items', null, {
      available: 1,
    });
    addItemMock.mockRejectedValue(error);

    const defaultVariant = mug.variants.find((v) => v.id === mug.defaultVariantId)!;
    render(
      <AddToCart
        product={mug}
        variant={defaultVariant}
        maxPerLine={10}
        currencyFormat={formatMoney}
      />,
    );

    const increaseBtn = screen.getByRole('button', { name: 'Increase quantity' });
    fireEvent.click(increaseBtn);

    fireEvent.click(screen.getByRole('button', { name: 'Add to cart — ৳2,900' }));

    await waitFor(() => {
      expect(
        screen.getByText("Only 1 left — we've updated the quantity."),
      ).toBeInTheDocument();
      const input = screen.getByLabelText(`Quantity for ${mug.name}`);
      expect(input).toHaveValue(1);
    });
  });

  it('Ember teapot variant renders Sold out button disabled', () => {
    render(
      <AddToCart
        product={teapot}
        variant={teapot.variants[0]}
        maxPerLine={10}
        currencyFormat={formatMoney}
      />,
    );

    const soldOutBtn = screen.getByRole('button', { name: 'Sold out' });
    expect(soldOutBtn).toBeInTheDocument();
    expect(soldOutBtn).toBeDisabled();
  });

  it('productJsonLd generates valid Schema.org structure and serializeJsonLd escapes tags safely', () => {
    const jsonLd = productJsonLd(mug, 'https://shop.test', 'Aurelo');
    expect(jsonLd.offers.lowPrice).toBe('1450.00');
    expect(jsonLd.image[0]).toBe('https://shop.test/mock/products/ondo-stoneware-mug-1.jpg');
    expect(jsonLd.brand.name).toBe('Aurelo');

    const maliciousObj = {
      name: 'Safe title </script><script>alert("pwned")</script>',
    };
    const serialized = serializeJsonLd(maliciousObj);
    expect(serialized).not.toContain('</script>');
    expect(serialized).toContain('\\u003c/script>');
  });

  describe('RelatedProducts Component', () => {
    it('renders nothing with empty list and renders heading with 4 products', () => {
      const { container, rerender } = render(<RelatedProducts products={[]} />);
      expect(container.firstChild).toBeNull();

      rerender(<RelatedProducts products={products.slice(0, 4)} />);
      expect(
        screen.getByRole('heading', { level: 2, name: 'You may also like' }),
      ).toBeInTheDocument();
    });
  });
});
