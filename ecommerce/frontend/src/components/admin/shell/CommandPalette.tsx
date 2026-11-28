'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { Dialog as RadixDialog } from 'radix-ui';
import { motion, AnimatePresence } from 'motion/react';
import { Search, FileText, Package, ShoppingBag, Plus, Upload, SunMoon } from 'lucide-react';
import { useAdminUiStore } from '@/stores/admin/ui-store';
import { useStaffStore } from '@/stores/admin/staff-store';
import { ADMIN_NAV } from './nav';
import { adminApi } from '@/lib/admin/browser';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import { duration } from '@/lib/motion/tokens';
import { cn } from '@/lib/cn';
import type { AdminProductListItem, AdminOrderListItem } from '@/lib/admin/types';

const DEBOUNCE_MS = 200;
const MIN_CHARS = 2;

function isTypingTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return el instanceof HTMLElement && el.isContentEditable;
}

interface PaletteAction {
  id: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>;
  actionId: string;
}

interface FlatOption {
  id: string;
  label: string;
  group: 'Pages' | 'Products' | 'Orders' | 'Actions';
  href?: string;
  actionId?: string;
}

export function CommandPalette() {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const reduced = usePrefersReducedMotion();

  const open = useAdminUiStore((s) => s.paletteOpen);
  const setPaletteOpen = useAdminUiStore((s) => s.setPaletteOpen);

  const staff = useStaffStore((s) => s.staff);
  const isViewer = staff?.role === 'viewer';

  const [q, setQ] = React.useState('');
  const [active, setActive] = React.useState(0);
  const [products, setProducts] = React.useState<AdminProductListItem[]>([]);
  const [orders, setOrders] = React.useState<AdminOrderListItem[]>([]);
  const [loading, setLoading] = React.useState(false);

  const requestId = React.useRef(0);
  const trimmed = q.trim();

  // Reset state when opening/closing
  const handleOpenChange = React.useCallback(
    (next: boolean) => {
      setPaletteOpen(next);
      if (!next) {
        requestId.current += 1;
        setQ('');
        setActive(0);
        setProducts([]);
        setOrders([]);
        setLoading(false);
      }
    },
    [setPaletteOpen],
  );

  // Global key bindings: Ctrl/Cmd+K, /, Escape
  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (isTypingTarget(document.activeElement)) return;
        e.preventDefault();
        setPaletteOpen(true);
      }
      if (e.key === 'Escape') {
        setPaletteOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setPaletteOpen]);

  // Fetch products and orders when query >= 2 chars
  React.useEffect(() => {
    if (trimmed.length < MIN_CHARS) {
      return;
    }

    const id = ++requestId.current;
    const timer = window.setTimeout(() => {
      setLoading(true);
      Promise.all([
        adminApi.products.list({ q: trimmed, pageSize: 5 }).catch(() => null),
        adminApi.orders.list({ q: trimmed, pageSize: 5 }).catch(() => null),
      ]).then(([prodRes, ordRes]) => {
        if (id !== requestId.current) return;
        setProducts(prodRes?.items || []);
        setOrders(ordRes?.items || []);
        setLoading(false);
      });
    }, DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [trimmed]);

  const effectiveProducts = React.useMemo(() => {
    return trimmed.length < MIN_CHARS ? [] : products;
  }, [trimmed, products]);

  const effectiveOrders = React.useMemo(() => {
    return trimmed.length < MIN_CHARS ? [] : orders;
  }, [trimmed, orders]);
  const effectiveLoading = trimmed.length < MIN_CHARS ? false : loading;

  // Available Actions
  const availableActions: PaletteAction[] = React.useMemo(() => {
    const list: PaletteAction[] = [];
    if (!isViewer) {
      list.push({
        id: 'action-add-product',
        label: 'Add product',
        icon: Plus,
        actionId: 'action-add-product',
      });
    }
    list.push({
      id: 'action-upload-images',
      label: 'Upload images',
      icon: Upload,
      actionId: 'action-upload-images',
    });
    list.push({
      id: 'action-switch-theme',
      label: 'Switch theme',
      icon: SunMoon,
      actionId: 'action-switch-theme',
    });
    return list;
  }, [isViewer]);

  // Filter groups
  const filteredPages = React.useMemo(() => {
    if (!trimmed) return ADMIN_NAV;
    const lower = trimmed.toLowerCase();
    return ADMIN_NAV.filter((item) => item.label.toLowerCase().includes(lower));
  }, [trimmed]);

  const filteredActions = React.useMemo(() => {
    if (!trimmed) return availableActions;
    const lower = trimmed.toLowerCase();
    return availableActions.filter((a) => a.label.toLowerCase().includes(lower));
  }, [trimmed, availableActions]);

  // Flattened options for keyboard navigation
  const flatOptions: FlatOption[] = React.useMemo(() => {
    const list: FlatOption[] = [];

    // Pages
    filteredPages.forEach((p) => {
      list.push({
        id: `page-${p.href}`,
        label: p.label,
        group: 'Pages',
        href: p.href,
      });
    });

    // Products
    if (trimmed.length >= MIN_CHARS) {
      effectiveProducts.forEach((p) => {
        list.push({
          id: `product-${p.id}`,
          label: p.name,
          group: 'Products',
          href: `/admin/products/${p.id}`,
        });
      });

      // Orders
      effectiveOrders.forEach((o) => {
        list.push({
          id: `order-${o.number}`,
          label: `${o.number} · ${o.customer?.name || ''}`,
          group: 'Orders',
          href: `/admin/orders/${o.number}`,
        });
      });
    }

    // Actions
    filteredActions.forEach((a) => {
      list.push({
        id: a.id,
        label: a.label,
        group: 'Actions',
        actionId: a.actionId,
      });
    });

    return list;
  }, [filteredPages, effectiveProducts, effectiveOrders, filteredActions, trimmed]);

  const safeActive = active < flatOptions.length ? active : 0;

  const choose = (opt: FlatOption) => {
    handleOpenChange(false);
    if (opt.href) {
      router.push(opt.href);
    } else if (opt.actionId === 'action-upload-images') {
      router.push('/admin/media?upload=1');
    } else if (opt.actionId === 'action-switch-theme') {
      setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
    } else if (opt.actionId === 'action-add-product') {
      router.push('/admin/products/new');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      handleOpenChange(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatOptions.length > 0) {
        setActive((prev) => (prev + 1) % flatOptions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatOptions.length > 0) {
        setActive((prev) => (prev - 1 + flatOptions.length) % flatOptions.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (flatOptions.length > 0 && safeActive >= 0 && safeActive < flatOptions.length) {
        choose(flatOptions[safeActive]);
      }
    }
  };

  return (
    <RadixDialog.Root open={open} onOpenChange={handleOpenChange}>
      <AnimatePresence>
        {open && (
          <RadixDialog.Portal forceMount>
            <RadixDialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: duration.fast }}
                className="fixed inset-0 z-(--aur-z-modal) bg-overlay backdrop-blur-xs"
              />
            </RadixDialog.Overlay>

            <RadixDialog.Content asChild>
              <div className="fixed inset-0 z-(--aur-z-modal) flex items-start justify-center p-4 pt-16 sm:pt-24 pointer-events-none">
                <motion.div
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -8 }}
                  animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -8 }}
                  transition={{ duration: duration.fast }}
                  className="pointer-events-auto w-full max-w-xl rounded-xl border border-border/80 bg-surface/95 backdrop-blur-xl shadow-modal overflow-hidden flex flex-col glow-accent"
                >
                  <RadixDialog.Title className="sr-only">Search admin</RadixDialog.Title>
                  <RadixDialog.Description className="sr-only">
                    Search pages, products, orders and actions
                  </RadixDialog.Description>

                  {/* Search Input Bar */}
                  <div className="flex items-center border-b border-border px-4 py-3 gap-3">
                    <Search
                      size={18}
                      strokeWidth={1.5}
                      className="text-fg-muted shrink-0"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      role="combobox"
                      aria-expanded={true}
                      aria-controls="admin-palette-list"
                      aria-label="Search admin"
                      aria-activedescendant={flatOptions[safeActive]?.id}
                      placeholder="Search admin…"
                      value={q}
                      autoFocus
                      onChange={(e) => {
                        setQ(e.target.value);
                        setActive(0);
                      }}
                      onKeyDown={handleKeyDown}
                      className="flex-1 bg-transparent text-body text-fg placeholder:text-fg-muted outline-none"
                    />
                    {effectiveLoading && (
                      <span className="text-caption text-fg-muted animate-pulse">Searching...</span>
                    )}
                  </div>

                  {/* Results list */}
                  <div
                    id="admin-palette-list"
                    role="listbox"
                    className="max-h-96 overflow-y-auto p-2 space-y-4"
                  >
                    {flatOptions.length === 0 ? (
                      <div className="p-8 text-center text-body-sm text-fg-muted">
                        No results found for “{trimmed}”
                      </div>
                    ) : (
                      <>
                        {/* Pages Group */}
                        {filteredPages.length > 0 && (
                          <div role="group" aria-label="Pages" className="space-y-1">
                            <div className="px-3 py-1 text-label-caps text-fg-muted font-medium">
                              Pages
                            </div>
                            {filteredPages.map((page) => {
                              const optIndex = flatOptions.findIndex(
                                (o) => o.id === `page-${page.href}`,
                              );
                              const isSelected = safeActive === optIndex;
                              const Icon = page.icon || FileText;

                              return (
                                <button
                                  key={page.href}
                                  id={`page-${page.href}`}
                                  role="option"
                                  aria-selected={isSelected}
                                  type="button"
                                  onClick={() =>
                                    flatOptions[optIndex] && choose(flatOptions[optIndex])
                                  }
                                  className={cn(
                                    'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-body transition-colors',
                                    isSelected
                                      ? 'bg-surface-2 text-fg font-medium'
                                      : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                                  )}
                                >
                                  <Icon size={18} strokeWidth={1.5} className="shrink-0" />
                                  <span className="flex-1 truncate">{page.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Products Group */}
                        {trimmed.length >= MIN_CHARS && effectiveProducts.length > 0 && (
                          <div role="group" aria-label="Products" className="space-y-1">
                            <div className="px-3 py-1 text-label-caps text-fg-muted font-medium">
                              Products
                            </div>
                            {effectiveProducts.map((prod) => {
                              const optIndex = flatOptions.findIndex(
                                (o) => o.id === `product-${prod.id}`,
                              );
                              const isSelected = safeActive === optIndex;

                              return (
                                <button
                                  key={prod.id}
                                  id={`product-${prod.id}`}
                                  role="option"
                                  aria-selected={isSelected}
                                  type="button"
                                  onClick={() =>
                                    flatOptions[optIndex] && choose(flatOptions[optIndex])
                                  }
                                  className={cn(
                                    'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-body transition-colors',
                                    isSelected
                                      ? 'bg-surface-2 text-fg font-medium'
                                      : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                                  )}
                                >
                                  <Package size={18} strokeWidth={1.5} className="shrink-0" />
                                  <span className="flex-1 truncate">{prod.name}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Orders Group */}
                        {trimmed.length >= MIN_CHARS && effectiveOrders.length > 0 && (
                          <div role="group" aria-label="Orders" className="space-y-1">
                            <div className="px-3 py-1 text-label-caps text-fg-muted font-medium">
                              Orders
                            </div>
                            {effectiveOrders.map((ord) => {
                              const optIndex = flatOptions.findIndex(
                                (o) => o.id === `order-${ord.number}`,
                              );
                              const isSelected = safeActive === optIndex;

                              return (
                                <button
                                  key={ord.number}
                                  id={`order-${ord.number}`}
                                  role="option"
                                  aria-selected={isSelected}
                                  type="button"
                                  onClick={() =>
                                    flatOptions[optIndex] && choose(flatOptions[optIndex])
                                  }
                                  className={cn(
                                    'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-body transition-colors',
                                    isSelected
                                      ? 'bg-surface-2 text-fg font-medium'
                                      : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                                  )}
                                >
                                  <ShoppingBag size={18} strokeWidth={1.5} className="shrink-0" />
                                  <span className="flex-1 truncate">
                                    {ord.number} · {ord.customer?.name || ''}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Actions Group */}
                        {filteredActions.length > 0 && (
                          <div role="group" aria-label="Actions" className="space-y-1">
                            <div className="px-3 py-1 text-label-caps text-fg-muted font-medium">
                              Actions
                            </div>
                            {filteredActions.map((action) => {
                              const optIndex = flatOptions.findIndex((o) => o.id === action.id);
                              const isSelected = safeActive === optIndex;
                              const Icon = action.icon;

                              return (
                                <button
                                  key={action.id}
                                  id={action.id}
                                  role="option"
                                  aria-selected={isSelected}
                                  type="button"
                                  onClick={() =>
                                    flatOptions[optIndex] && choose(flatOptions[optIndex])
                                  }
                                  className={cn(
                                    'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-body transition-colors',
                                    isSelected
                                      ? 'bg-surface-2 text-fg font-medium'
                                      : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                                  )}
                                >
                                  <Icon size={18} strokeWidth={1.5} className="shrink-0" />
                                  <span className="flex-1 truncate">{action.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Footer shortcut hints */}
                  <div className="border-t border-border px-4 py-2.5 bg-surface-2/40 flex items-center justify-between text-caption text-fg-muted">
                    <span>Use ↑↓ to navigate</span>
                    <span>Enter to select · Esc to close</span>
                  </div>
                </motion.div>
              </div>
            </RadixDialog.Content>
          </RadixDialog.Portal>
        )}
      </AnimatePresence>
    </RadixDialog.Root>
  );
}
