import { Container } from '@/components/ui/Container';
import { Skeleton } from '@/components/ui/Skeleton';
import ProductCardSkeleton from '@/components/product/ProductCardSkeleton';

export default function ShopLoading() {
  return (
    <Container className="py-8 lg:py-12" aria-busy="true">
      <span className="sr-only">Loading products…</span>
      <div className="space-y-3 pb-8 border-b border-border">
        <Skeleton className="h-12 w-72 rounded-sm" />
        <Skeleton className="h-4 w-40 rounded-sm" />
      </div>
      <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 lg:grid-cols-3 2xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <ProductCardSkeleton key={i} />
        ))}
      </div>
    </Container>
  );
}
