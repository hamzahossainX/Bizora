import Link from 'next/link';
import { Container } from '@/components/ui/Container';
import { Button } from '@/components/ui/Button';

export default function ProductNotFound() {
  return (
    <Container className="py-24 text-center space-y-6">
      <h1 className="font-display text-display-lg text-fg">
        We couldn&apos;t find that product.
      </h1>
      <p className="text-body-lg text-fg-muted max-w-md mx-auto">
        The product you are looking for might have been moved, renamed, or is temporarily
        unavailable.
      </p>
      <div>
        <Button asChild variant="primary">
          <Link href="/shop">Browse the shop</Link>
        </Button>
      </div>
    </Container>
  );
}
