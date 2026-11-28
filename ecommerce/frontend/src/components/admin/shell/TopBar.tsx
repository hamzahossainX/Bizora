'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, Rows3, Rows4, Search } from 'lucide-react';
import { useAdminUiStore } from '@/stores/admin/ui-store';
import { getBreadcrumbs } from './breadcrumbs';
import ThemeToggle from '@/components/layout/ThemeToggle';
import { IconButton } from '@/components/ui/IconButton';

export function TopBar() {
  const pathname = usePathname();
  const setMobileNavOpen = useAdminUiStore((s) => s.setMobileNavOpen);
  const setPaletteOpen = useAdminUiStore((s) => s.setPaletteOpen);
  const density = useAdminUiStore((s) => s.density);
  const setDensity = useAdminUiStore((s) => s.setDensity);

  const crumbs = React.useMemo(() => getBreadcrumbs(pathname), [pathname]);

  const toggleDensity = () => {
    setDensity(density === 'comfortable' ? 'compact' : 'comfortable');
  };

  return (
    <header className="sticky top-0 z-(--aur-z-sticky) flex h-16 w-full items-center justify-between border-b border-border/80 bg-bg/85 backdrop-blur-md px-4 lg:px-8">
      {/* Left: Mobile hamburger + Breadcrumbs */}
      <div className="flex items-center gap-3">
        <IconButton
          aria-label="Open navigation"
          onClick={() => setMobileNavOpen(true)}
          className="lg:hidden"
        >
          <Menu size={20} strokeWidth={1.5} aria-hidden="true" />
        </IconButton>

        <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-body">
          {crumbs.map((crumb, idx) => {
            const isLast = idx === crumbs.length - 1;
            return (
              <React.Fragment key={crumb.href}>
                {idx > 0 && <span className="text-fg-muted select-none">/</span>}
                {isLast ? (
                  <span className="font-medium text-fg" aria-current="page">
                    {crumb.label}
                  </span>
                ) : (
                  <Link href={crumb.href} className="text-fg-muted hover:text-fg transition-colors">
                    {crumb.label}
                  </Link>
                )}
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      {/* Right controls */}
      <div className="flex items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="inline-flex h-9 items-center gap-2 rounded-full border border-border/80 bg-surface/80 px-3.5 text-caption text-fg-muted hover:text-fg hover:bg-surface hover:border-accent/40 shadow-xs transition-all focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
        >
          <Search size={14} strokeWidth={1.5} aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">Search admin</span>
          <kbd
            aria-hidden="true"
            className="hidden sm:inline-block rounded border border-border bg-bg px-1 py-0.5 font-mono text-caption text-fg-muted"
          >
            ⌘K
          </kbd>
        </button>

        <IconButton
          aria-label={density === 'comfortable' ? 'Use compact rows' : 'Use comfortable rows'}
          onClick={toggleDensity}
          className="h-9 w-9 text-fg-muted hover:text-fg"
        >
          {density === 'comfortable' ? (
            <Rows4 size={18} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Rows3 size={18} strokeWidth={1.5} aria-hidden="true" />
          )}
        </IconButton>

        <ThemeToggle />
      </div>
    </header>
  );
}
