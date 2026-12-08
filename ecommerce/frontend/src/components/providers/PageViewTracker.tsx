'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';
import { track } from '@/lib/analytics/tracker';

/** Sends one page_view per client-side route change (storefront routes only). */
export default function PageViewTracker() {
  const pathname = usePathname();

  React.useEffect(() => {
    if (!pathname || pathname.startsWith('/admin')) return;
    track({ type: 'page_view' });
  }, [pathname]);

  return null;
}
