import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import * as React from 'react';
import productsFixture from '@/mocks/fixtures/products.json';
import storeFixture from '@/mocks/fixtures/store.json';
import type { Product, StoreConfig } from '@/lib/api/types';
import ProductView from '@/components/product/ProductView';
import ProductGallery from '@/components/product/ProductGallery';
import ProductDetails from '@/components/product/ProductDetails';
import StockBadge from '@/components/product/StockBadge';
import ProductNotFound from '@/app/(store)/products/[slug]/not-found';

const replaceSpy = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: replaceSpy,
  }),
  useSearchParams: () => new URLSearchParams('variant=var_still-bed-linen_ash_double'),
  usePathname: () => '/products/still-bed-linen',
}));

const products = productsFixture.items as unknown as Product[];
const stillBedLinen = products.find((p) => p.slug === 'still-bed-linen')!;
const store = storeFixture as unknown as StoreConfig;

describe('SF-21: Product detail page — layout, gallery, details, stock, loading and 404', () => {
  beforeEach(() => {
    replaceSpy.mockClear();
  });

  it('ProductView with still-bed-linen renders title, ash color from URL, price, delivery, and stock badge', () => {
    render(<ProductView product={stillBedLinen} store={store} />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Still Bed Linen' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Color:').parentElement).toHaveTextContent('Color: Ash');
    expect(screen.getByText('৳11,800')).toBeInTheDocument();
    expect(screen.getByText('Free standard delivery over ৳5,000.')).toBeInTheDocument();
    expect(within(screen.getByTestId('stock-badge')).getByText('In stock')).toBeInTheDocument();
  });

  it('clicking radio "King, sold out" calls replace and updates stock badge to Sold out', () => {
    render(<ProductView product={stillBedLinen} store={store} />);

    const kingSoldOutRadio = screen.getByRole('radio', { name: 'King, sold out' });
    expect(kingSoldOutRadio).toBeInTheDocument();

    fireEvent.click(kingSoldOutRadio);

    expect(replaceSpy).toHaveBeenCalledWith('?variant=var_still-bed-linen_ash_king', {
      scroll: false,
    });
    expect(within(screen.getByTestId('stock-badge')).getByText('Sold out')).toBeInTheDocument();
  });

  it('ProductGallery with 3 images handles thumbnails and zoom dialog', () => {
    const images = [
      { url: '/images/products/bed-1.jpg', alt: 'Image 1', width: 800, height: 1000 },
      { url: '/images/products/bed-2.jpg', alt: 'Image 2', width: 800, height: 1000 },
      { url: '/images/products/bed-3.jpg', alt: 'Image 3', width: 800, height: 1000 },
    ];

    render(<ProductGallery images={images} productName="Still Bed Linen" />);

    const btn1 = screen.getByRole('button', { name: 'Show image 1 of 3' });
    expect(btn1).toHaveAttribute('aria-pressed', 'true');

    const btn3 = screen.getByRole('button', { name: 'Show image 3 of 3' });
    expect(btn3).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(btn3);
    expect(btn3).toHaveAttribute('aria-pressed', 'true');

    const zoomBtn = screen.getByRole('button', { name: 'Zoom image' });
    fireEvent.click(zoomBtn);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close zoom' })).toBeInTheDocument();
  });

  it('ProductDetails opens description by default and expands delivery & returns upon click', () => {
    render(<ProductDetails product={stillBedLinen} store={store} />);

    const descTrigger = screen.getByRole('button', { name: 'Description' });
    expect(descTrigger).toHaveAttribute('data-state', 'open');

    const deliveryTrigger = screen.getByRole('button', { name: /Delivery & returns/i });
    fireEvent.click(deliveryTrigger);

    expect(
      screen.getByText(/Standard delivery: 3–5 working days\./),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Unused items can be returned within 14 days\./),
    ).toBeInTheDocument();
  });

  it('StockBadge with low_stock status renders correct warning copy', () => {
    render(<StockBadge status="low_stock" />);
    expect(screen.getByText('Low stock — order soon')).toBeInTheDocument();
  });

  it('ProductNotFound renders 404 heading and link to shop', () => {
    render(<ProductNotFound />);
    expect(
      screen.getByRole('heading', { level: 1, name: "We couldn't find that product." }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse the shop' })).toHaveAttribute(
      'href',
      '/shop',
    );
  });
});
