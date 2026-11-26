import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { serverApi } from '@/lib/api/server';
import { ApiError } from '@/lib/api/errors';
import { Container } from '@/components/ui/Container';
import ProductView from '@/components/product/ProductView';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  try {
    const product = await serverApi.catalog.getProduct(slug);
    return {
      title: product.name,
      description: product.description[0],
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

  try {
    [product, store] = await Promise.all([
      serverApi.catalog.getProduct(slug),
      serverApi.store.get(),
    ]);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      notFound();
    }
    throw err;
  }

  return (
    <Container className="py-8 lg:py-12">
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
    </Container>
  );
}
