import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { serverApi } from '@/lib/api/server';
import { ApiError } from '@/lib/api/errors';
import { Container } from '@/components/ui/Container';
import ProductView from '@/components/product/ProductView';
import RelatedProducts from '@/components/product/RelatedProducts';
import { productJsonLd, serializeJsonLd } from '@/lib/product/json-ld';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  try {
    const product = await serverApi.catalog.getProduct(slug);
    const firstImage = product.images[0];
    return {
      title: product.name,
      description: product.description[0],
      openGraph: firstImage
        ? {
            images: [
              {
                url: firstImage.url,
                width: firstImage.width,
                height: firstImage.height,
                alt: firstImage.alt || product.name,
              },
            ],
          }
        : undefined,
    };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      notFound();
    }
    throw err;
  }
}

export default async function ProductPage({ params }: PageProps) {
  const { slug } = await params;
  let product;
  let store;
  let related;

  try {
    [product, store, related] = await Promise.all([
      serverApi.catalog.getProduct(slug),
      serverApi.store.get(),
      serverApi.catalog.getRelated(slug, 4),
    ]);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      notFound();
    }
    throw err;
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

  return (
    <Container className="py-8 lg:py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(productJsonLd(product, siteUrl, store.name)),
        }}
      />
      <nav aria-label="Breadcrumb" className="mb-6">
        <ol className="flex items-center gap-2 text-small text-fg-muted">
          <li>
            <Link href="/shop" className="hover:text-fg transition-colors">
              Shop
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link
              href={`/shop?category=${product.category.slug}`}
              className="hover:text-fg transition-colors"
            >
              {product.category.name}
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-fg font-medium">
            {product.name}
          </li>
        </ol>
      </nav>

      <ProductView product={product} store={store} />
      <RelatedProducts products={related} />
    </Container>
  );
}
