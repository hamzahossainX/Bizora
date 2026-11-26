import type { Product } from '@/lib/api/types';

export function productJsonLd(product: Product, siteUrl: string, storeName: string) {
  const defaultVariant =
    product.variants.find((v) => v.id === product.defaultVariantId) ?? product.variants[0];

  const minAmount = Math.min(...product.variants.map((v) => v.price.amount));
  const maxAmount = Math.max(...product.variants.map((v) => v.price.amount));

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.description.join(' '),
    image: product.images.map((img) => new URL(img.url, siteUrl).toString()),
    sku: defaultVariant ? defaultVariant.sku : '',
    brand: {
      '@type': 'Brand',
      name: storeName,
    },
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: product.price.currency,
      lowPrice: (minAmount / 100).toFixed(2),
      highPrice: (maxAmount / 100).toFixed(2),
      offerCount: product.variants.length,
      availability:
        product.stockStatus === 'out_of_stock'
          ? 'https://schema.org/OutOfStock'
          : 'https://schema.org/InStock',
    },
  };
}

export function serializeJsonLd(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}
