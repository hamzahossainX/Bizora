import { Container } from '@/components/ui/Container';
import { Skeleton } from '@/components/ui/Skeleton';

export default function ProductLoading() {
  return (
    <Container className="py-8 lg:py-12" aria-busy="true">
      <div className="sr-only">Loading product…</div>
      <div className="lg:grid lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-7">
          <Skeleton className="aspect-4/5 w-full rounded-lg" />
        </div>
        <div className="lg:col-span-5 mt-8 lg:mt-0 space-y-6">
          <Skeleton className="h-6 w-24 rounded-pill" />
          <Skeleton className="h-10 w-3/4 rounded-md" />
          <Skeleton className="h-6 w-1/2 rounded-md" />
          <Skeleton className="h-8 w-32 rounded-md" />
          <Skeleton className="h-24 w-full rounded-md" />
        </div>
      </div>
    </Container>
  );
}
