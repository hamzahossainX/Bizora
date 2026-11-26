'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { motion, AnimatePresence } from 'motion/react';
import { Search, X } from 'lucide-react';
import { useUiStore } from '@/stores/ui-store';
import { browserApi } from '@/lib/api/browser';
import { formatMoney } from '@/lib/format/money';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import { duration } from '@/lib/motion/tokens';
import { Skeleton } from '@/components/ui/Skeleton';
import type { Suggest } from '@/lib/api/types';

type Status = 'idle' | 'loading' | 'results' | 'empty' | 'error';

type Option = { id: string; href: string };

const DEBOUNCE_MS = 200;
const MIN_CHARS = 2;

const POPULAR = [
  { label: 'Mugs', href: '/shop?q=mug' },
  { label: 'Linen', href: '/shop?q=linen' },
  { label: 'Lamps', href: '/shop?q=lamp' },
] as const;

function isTypingTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return el instanceof HTMLElement && el.isContentEditable;
}

function shopHref(q: string): string {
  return `/shop?q=${encodeURIComponent(q)}`;
}

const optionClass =
  'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-body text-fg transition-colors hover:bg-surface-2';

export default function SearchDialog() {
  const router = useRouter();
  const open = useUiStore((s) => s.searchOpen);
  const setSearchOpen = useUiStore((s) => s.setSearchOpen);
  const reduced = usePrefersReducedMotion();

  const [q, setQ] = React.useState('');
  const [status, setStatus] = React.useState<Status>('idle');
  const [data, setData] = React.useState<Suggest | null>(null);
  const [active, setActive] = React.useState(-1);
  const requestId = React.useRef(0);

  const trimmed = q.trim();

  const reset = React.useCallback(() => {
    requestId.current += 1;
    setQ('');
    setStatus('idle');
    setData(null);
    setActive(-1);
  }, []);

  const handleOpenChange = React.useCallback(
    (next: boolean) => {
      setSearchOpen(next);
      if (!next) reset();
    },
    [setSearchOpen, reset],
  );

  // Global shortcuts: ⌘K / Ctrl K anywhere, "/" outside text fields.
  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (isTypingTarget(document.activeElement)) return;
        e.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setSearchOpen]);

  // Debounced suggestions; out-of-order responses are ignored.
  React.useEffect(() => {
    if (trimmed.length < MIN_CHARS) return;
    const timer = window.setTimeout(() => {
      const id = ++requestId.current;
      browserApi.catalog
        .suggest(trimmed)
        .then((res) => {
          if (id !== requestId.current) return;
          setData(res);
          setStatus(res.products.length === 0 && res.categories.length === 0 ? 'empty' : 'results');
        })
        .catch(() => {
          if (id !== requestId.current) return;
          setStatus('error');
        });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [trimmed]);

  function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const value = e.target.value;
    requestId.current += 1;
    setQ(value);
    setActive(-1);
    setStatus(value.trim().length >= MIN_CHARS ? 'loading' : 'idle');
  }

  const options: Option[] = React.useMemo(() => {
    if (status !== 'results' || !data) return [];
    const list: Option[] = [];
    data.products.forEach((p) => list.push({ id: '', href: `/products/${p.slug}` }));
    data.categories.forEach((c) => list.push({ id: '', href: `/shop?category=${c.slug}` }));
    list.push({ id: '', href: shopHref(trimmed) });
    return list.map((o, i) => ({ ...o, id: `search-opt-${i}` }));
  }, [status, data, trimmed]);

  function choose(href: string) {
    handleOpenChange(false);
    router.push(href);
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (options.length === 0) return;
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((cur) => {
        if (cur < 0) return step === 1 ? 0 : options.length - 1;
        return (cur + step + options.length) % options.length;
      });
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const opt = active >= 0 ? options[active] : undefined;
      if (opt) {
        choose(opt.href);
      } else if (trimmed.length > 0) {
        choose(shopHref(trimmed));
      }
    }
  }

  const activeId = active >= 0 ? options[active]?.id : undefined;

  React.useEffect(() => {
    if (!activeId) return;
    document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function optionAt(i: number) {
    return { opt: options[i], selected: i === active };
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: duration.base }}
                className="fixed inset-0 z-(--aur-z-overlay) bg-overlay backdrop-blur-xs"
              />
            </Dialog.Overlay>

            <Dialog.Content asChild aria-describedby={undefined} forceMount>
              <div className="fixed inset-0 z-(--aur-z-drawer) overflow-y-auto px-4 pt-16 sm:pt-24 flex justify-center items-start pointer-events-none">
                <motion.div
                  initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
                  animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
                  transition={{ duration: duration.base }}
                  className="pointer-events-auto mx-auto w-full max-w-2xl rounded-lg bg-surface shadow-float focus:outline-none"
                >
                  <Dialog.Title className="sr-only">Search</Dialog.Title>

                  <div className="flex items-center gap-3 border-b border-border px-4">
                    <Search
                      size={20}
                      strokeWidth={1.5}
                      aria-hidden="true"
                      className="shrink-0 text-fg-muted"
                    />
                    <label className="sr-only" htmlFor="site-search">
                      Search products
                    </label>
                    <input
                      id="site-search"
                      type="search"
                      autoFocus
                      role="combobox"
                      aria-expanded={status === 'results'}
                      aria-controls="search-results"
                      aria-autocomplete="list"
                      aria-activedescendant={activeId}
                      autoComplete="off"
                      placeholder="Search mugs, linen, lamps…"
                      value={q}
                      onChange={onChange}
                      onKeyDown={onInputKeyDown}
                      className="h-14 min-w-0 flex-1 bg-transparent text-body-lg text-fg placeholder:text-fg-muted focus:outline-none"
                    />
                    <kbd className="hidden shrink-0 items-center rounded border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-caption text-fg-muted sm:inline-flex">
                      Esc
                    </kbd>
                    <button
                      type="button"
                      onClick={() => handleOpenChange(false)}
                      aria-label="Close search"
                      className="p-1.5 rounded-full text-fg-muted hover:text-fg hover:bg-surface-2 transition-colors sm:hidden"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <div className="max-h-96 overflow-y-auto p-3">
                    {status === 'idle' && (
                      <div className="space-y-3 p-1">
                        <h2 className="text-label text-fg-muted">Popular</h2>
                        <ul className="flex flex-wrap gap-2">
                          {POPULAR.map((chip) => (
                            <li key={chip.href}>
                              <Link
                                href={chip.href}
                                onClick={() => handleOpenChange(false)}
                                className="inline-flex min-h-11 items-center rounded-pill border border-border px-4 text-body-sm text-fg transition-colors hover:bg-surface-2"
                              >
                                {chip.label}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {status === 'loading' && (
                      <div className="space-y-2" aria-busy="true">
                        <Skeleton className="h-12 rounded-md" />
                        <Skeleton className="h-12 rounded-md" />
                        <Skeleton className="h-12 rounded-md" />
                      </div>
                    )}

                    {status === 'empty' && (
                      <p className="p-3 text-body text-fg-muted">
                        Nothing found for “{trimmed}”. Try a shorter word.
                      </p>
                    )}

                    {status === 'error' && (
                      <p className="p-3 text-body text-fg-muted">
                        Search is unavailable right now.
                      </p>
                    )}

                    {status === 'results' && data && (
                      <ul
                        id="search-results"
                        role="listbox"
                        aria-label="Suggestions"
                        className="space-y-3"
                      >
                        {data.products.length > 0 && (
                          <li role="group" aria-label="Products">
                            <div aria-hidden="true" className="px-3 pb-1 text-label text-fg-muted">
                              Products
                            </div>
                            <ul role="none">
                              {data.products.map((p, i) => {
                                const { opt, selected } = optionAt(i);
                                return (
                                  <li
                                    key={p.slug}
                                    id={opt?.id}
                                    role="option"
                                    aria-selected={selected}
                                    className={selected ? 'rounded-md bg-surface-2' : undefined}
                                  >
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      onClick={() => choose(`/products/${p.slug}`)}
                                      className={optionClass}
                                    >
                                      {p.image ? (
                                        <Image
                                          src={p.image.url}
                                          alt=""
                                          width={40}
                                          height={50}
                                          className="h-12 w-10 shrink-0 rounded-sm object-cover"
                                        />
                                      ) : (
                                        <span
                                          aria-hidden="true"
                                          className="h-12 w-10 shrink-0 rounded-sm bg-surface-2"
                                        />
                                      )}
                                      <span className="flex-1 truncate">{p.name}</span>
                                      <span className="shrink-0 text-body-sm text-fg-muted">
                                        {formatMoney(p.price)}
                                      </span>
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          </li>
                        )}

                        {data.categories.length > 0 && (
                          <li role="group" aria-label="Categories">
                            <div aria-hidden="true" className="px-3 pb-1 text-label text-fg-muted">
                              Categories
                            </div>
                            <ul role="none">
                              {data.categories.map((c, i) => {
                                const { opt, selected } = optionAt(data.products.length + i);
                                return (
                                  <li
                                    key={c.slug}
                                    id={opt?.id}
                                    role="option"
                                    aria-selected={selected}
                                    className={selected ? 'rounded-md bg-surface-2' : undefined}
                                  >
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      onClick={() => choose(`/shop?category=${c.slug}`)}
                                      className={optionClass}
                                    >
                                      {c.name}
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          </li>
                        )}

                        {(() => {
                          const { opt, selected } = optionAt(
                            data.products.length + data.categories.length,
                          );
                          return (
                            <li
                              id={opt?.id}
                              role="option"
                              aria-selected={selected}
                              className={`border-t border-border pt-2 ${selected ? 'rounded-md bg-surface-2' : ''}`}
                            >
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => choose(shopHref(trimmed))}
                                className={`${optionClass} font-medium`}
                              >
                                See all results for “{trimmed}”
                              </button>
                            </li>
                          );
                        })()}
                      </ul>
                    )}
                  </div>
                </motion.div>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
