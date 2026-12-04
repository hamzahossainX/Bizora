'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Dialog as RadixDialog } from 'radix-ui';
import { motion, AnimatePresence } from 'motion/react';
import { ExternalLink, LogOut, X } from 'lucide-react';
import { useAdminUiStore } from '@/stores/admin/ui-store';
import { useStaffStore } from '@/stores/admin/staff-store';
import { toast } from '@/stores/admin/toast-store';
import { ADMIN_NAV_GROUPS } from './nav';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { StatusPill } from '@/components/admin/ui/StatusPill';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import { spring, duration } from '@/lib/motion/tokens';
import { cn } from '@/lib/cn';

export function MobileNav() {
  const pathname = usePathname();
  const router = useRouter();
  const reduced = usePrefersReducedMotion();

  const mobileNavOpen = useAdminUiStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useAdminUiStore((s) => s.setMobileNavOpen);

  const staff = useStaffStore((s) => s.staff);
  const signOut = useStaffStore((s) => s.signOut);

  const handleSignOut = async () => {
    setMobileNavOpen(false);
    await signOut();
    toast.success('Signed out');
    router.replace('/admin/sign-in');
  };

  const isItemActive = (href: string) => {
    if (href === '/admin') {
      return pathname === '/admin';
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <RadixDialog.Root open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
      <AnimatePresence>
        {mobileNavOpen && (
          <RadixDialog.Portal forceMount>
            <RadixDialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: duration.fast }}
                className="fixed inset-0 z-(--aur-z-overlay) bg-overlay backdrop-blur-xs lg:hidden"
              />
            </RadixDialog.Overlay>

            <RadixDialog.Content asChild>
              <motion.div
                initial={reduced ? { opacity: 0 } : { x: '-100%', opacity: 1 }}
                animate={reduced ? { opacity: 1 } : { x: 0, opacity: 1 }}
                exit={reduced ? { opacity: 0 } : { x: '-100%', opacity: 1 }}
                transition={reduced ? { duration: 0.15 } : spring.snappy}
                className="fixed left-0 top-0 h-dvh w-72 bg-surface shadow-modal flex flex-col justify-between z-(--aur-z-drawer) focus:outline-none lg:hidden"
              >
                <div>
                  <div className="flex h-16 items-center justify-between border-b border-border px-4">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-title font-semibold text-fg">
                        Karughor
                      </span>
                      <Badge variant="accent">Admin</Badge>
                    </div>
                    <RadixDialog.Close asChild>
                      <IconButton
                        aria-label="Close navigation"
                        onClick={() => setMobileNavOpen(false)}
                      >
                        <X size={20} strokeWidth={1.5} aria-hidden="true" />
                      </IconButton>
                    </RadixDialog.Close>
                  </div>

                  <nav
                    aria-label="Mobile Admin"
                    className="overflow-y-auto p-3 space-y-4 max-h-[calc(100vh-14rem)]"
                  >
                    {ADMIN_NAV_GROUPS.map((group, groupIdx) => (
                      <div key={groupIdx} className="space-y-1">
                        {group.heading && (
                          <div className="px-3 pb-1 text-label-caps text-fg-muted font-medium">
                            {group.heading}
                          </div>
                        )}
                        {group.items.map((item) => {
                          const active = isItemActive(item.href);
                          const Icon = item.icon;

                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              onClick={() => setMobileNavOpen(false)}
                              aria-current={active ? 'page' : undefined}
                              className={cn(
                                'flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-body font-medium transition-colors',
                                active
                                  ? 'bg-surface-2 text-fg font-semibold'
                                  : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                              )}
                            >
                              <Icon
                                size={20}
                                strokeWidth={1.5}
                                aria-hidden="true"
                                className="shrink-0"
                              />
                              <span>{item.label}</span>
                            </Link>
                          );
                        })}
                      </div>
                    ))}
                  </nav>
                </div>

                <div className="border-t border-border p-3 space-y-3 bg-surface">
                  <Link
                    href="/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between rounded-md px-3 py-2 text-body text-fg-muted hover:bg-surface-2 hover:text-fg"
                  >
                    <span className="flex items-center gap-2">
                      <ExternalLink size={16} strokeWidth={1.5} aria-hidden="true" />
                      <span>View store</span>
                    </span>
                  </Link>

                  {staff && (
                    <div className="rounded-md border border-border bg-surface-2/40 p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-body font-medium text-fg truncate">{staff.name}</span>
                        <StatusPill kind="role" value={staff.role} />
                      </div>
                      <div className="text-caption text-fg-muted truncate">{staff.email}</div>
                    </div>
                  )}

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleSignOut}
                    className="w-full justify-center gap-2"
                  >
                    <LogOut size={16} strokeWidth={1.5} aria-hidden="true" />
                    <span>Sign out</span>
                  </Button>
                </div>
              </motion.div>
            </RadixDialog.Content>
          </RadixDialog.Portal>
        )}
      </AnimatePresence>
    </RadixDialog.Root>
  );
}
