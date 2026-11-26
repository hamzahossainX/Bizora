'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu } from 'lucide-react';
import { useUiStore } from '@/stores/ui-store';
import { Container } from '@/components/ui/Container';
import { IconButton } from '@/components/ui/IconButton';
import SearchButton from './SearchButton';
import AccountLink from './AccountLink';
import CartButton from './CartButton';
import ThemeToggle from './ThemeToggle';
import MobileNav from './MobileNav';
import type { Category } from '@/lib/api/types';

function MainNavInner() {
  const pathname = usePathname();

  const isHomeActive = pathname === '/';
  const isShopActive = pathname === '/shop' || pathname.startsWith('/products');
  const isAboutActive = pathname === '/about';

  return (
    <nav aria-label="Main" className="hidden lg:flex items-center gap-8">
      <Link
        href="/"
        aria-current={isHomeActive ? 'page' : undefined}
        className={`relative py-2 text-body font-medium transition-colors ${
          isHomeActive ? 'text-fg' : 'text-fg-muted hover:text-fg'
        }`}
      >
        <span>Home</span>
        <span
          className={`absolute inset-x-0 bottom-0 h-0.5 bg-accent origin-left transition-transform duration-200 ${
            isHomeActive ? 'scale-x-100' : 'scale-x-0'
          }`}
        />
      </Link>

      <Link
        href="/shop"
        aria-current={isShopActive ? 'page' : undefined}
        className={`relative py-2 text-body font-medium transition-colors ${
          isShopActive ? 'text-fg' : 'text-fg-muted hover:text-fg'
        }`}
      >
        <span>Shop</span>
        <span
          className={`absolute inset-x-0 bottom-0 h-0.5 bg-accent origin-left transition-transform duration-200 ${
            isShopActive ? 'scale-x-100' : 'scale-x-0'
          }`}
        />
      </Link>

      <Link
        href="/about"
        aria-current={isAboutActive ? 'page' : undefined}
        className={`relative py-2 text-body font-medium transition-colors ${
          isAboutActive ? 'text-fg' : 'text-fg-muted hover:text-fg'
        }`}
      >
        <span>About</span>
        <span
          className={`absolute inset-x-0 bottom-0 h-0.5 bg-accent origin-left transition-transform duration-200 ${
            isAboutActive ? 'scale-x-100' : 'scale-x-0'
          }`}
        />
      </Link>
    </nav>
  );
}

function MainNav() {
  return (
    <React.Suspense fallback={null}>
      <MainNavInner />
    </React.Suspense>
  );
}

export default function Header({
  storeName,
  categories,
}: {
  storeName: string;
  categories: Category[];
}) {
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  const [scrolled, setScrolled] = React.useState(false);

  React.useEffect(() => {
    let rafId: number | null = null;
    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        setScrolled(window.scrollY > 24);
        rafId = null;
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <header
      data-scrolled={scrolled}
      className="sticky top-0 z-(--aur-z-header) bg-bg/90 backdrop-blur-md border-b border-transparent data-[scrolled=true]:border-border data-[scrolled=true]:shadow-xs transition-all duration-200"
    >
      <Container>
        <div className="flex h-16 lg:h-18 items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <IconButton
              aria-label="Open menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden"
            >
              <Menu size={22} strokeWidth={1.5} aria-hidden="true" />
            </IconButton>

            <Link
              href="/"
              aria-label={`${storeName} home`}
              className="font-display text-title font-semibold tracking-tight text-fg"
            >
              {storeName}
            </Link>
          </div>

          <MainNav />

          <div className="flex items-center gap-1 sm:gap-2">
            <SearchButton />
            <div className="hidden sm:inline-flex">
              <ThemeToggle />
            </div>
            <AccountLink />
            <CartButton />
          </div>
        </div>
      </Container>
      <MobileNav categories={categories} />
    </header>
  );
}
