'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { motion, AnimatePresence } from 'motion/react';
import { X, LogIn, UserPlus, LogOut, Package } from 'lucide-react';
import { useUiStore } from '@/stores/ui-store';
import { useSessionStore } from '@/stores/session-store';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import { spring } from '@/lib/motion/tokens';
import { IconButton } from '@/components/ui/IconButton';
import ThemeToggle from '@/components/layout/ThemeToggle';
import type { Category } from '@/lib/api/types';

export default function MobileNav({}: { categories?: Category[] }) {
  const router = useRouter();
  const mobileNavOpen = useUiStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  const user = useSessionStore((s) => s.user);
  const status = useSessionStore((s) => s.status);
  const signOut = useSessionStore((s) => s.signOut);
  const isSignedIn = status === 'signed-in' && Boolean(user);
  const reducedMotion = usePrefersReducedMotion();

  const close = () => setMobileNavOpen(false);

  const handleSignOut = async () => {
    close();
    await signOut();
    router.push('/');
  };

  return (
    <Dialog.Root open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
      <AnimatePresence>
        {mobileNavOpen && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-(--aur-z-overlay) bg-overlay backdrop-blur-xs"
              />
            </Dialog.Overlay>

            <Dialog.Content asChild>
              <motion.div
                initial={{ x: reducedMotion ? 0 : '-100%', opacity: reducedMotion ? 0 : 1 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: reducedMotion ? 0 : '-100%', opacity: reducedMotion ? 0 : 1 }}
                transition={reducedMotion ? { duration: 0.15 } : spring.snappy}
                className="fixed inset-y-0 left-0 z-(--aur-z-drawer) flex w-full max-w-sm flex-col bg-surface shadow-modal focus:outline-none"
              >
                <div className="flex h-16 items-center justify-between border-b border-border px-6">
                  <Dialog.Title className="font-display text-title">Menu</Dialog.Title>
                  <Dialog.Close asChild>
                    <IconButton aria-label="Close menu" onClick={close}>
                      <X size={20} strokeWidth={1.5} aria-hidden="true" />
                    </IconButton>
                  </Dialog.Close>
                </div>

                <div className="flex-1 overflow-y-auto px-6 py-6">
                  {/* Primary 3-Item Navigation */}
                  <nav aria-label="Mobile Navigation" className="flex flex-col gap-1">
                    <Link
                      href="/"
                      onClick={close}
                      className="rounded-lg px-3 py-3 text-body-lg font-medium text-fg hover:bg-surface-2 transition-colors"
                    >
                      Home
                    </Link>
                    <Link
                      href="/shop"
                      onClick={close}
                      className="rounded-lg px-3 py-3 text-body-lg font-medium text-fg hover:bg-surface-2 transition-colors"
                    >
                      Shop
                    </Link>
                    <Link
                      href="/#about"
                      onClick={close}
                      className="rounded-lg px-3 py-3 text-body-lg font-medium text-fg hover:bg-surface-2 transition-colors"
                    >
                      About
                    </Link>
                  </nav>

                  {/* Account / Authentication Section */}
                  <div className="my-6 border-t border-border pt-6">
                    {isSignedIn ? (
                      <div className="space-y-4">
                        <div className="px-3 py-2 rounded-lg bg-surface-2">
                          <p className="text-body-sm font-semibold text-fg">
                            {user?.firstName} {user?.lastName}
                          </p>
                          <p className="text-caption text-fg-muted truncate">{user?.email}</p>
                        </div>
                        <Link
                          href="/account"
                          onClick={close}
                          className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-body font-medium text-fg hover:bg-surface-2 transition-colors"
                        >
                          <Package size={18} className="text-fg-muted" />
                          My Orders & Account
                        </Link>
                        <button
                          type="button"
                          onClick={handleSignOut}
                          className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-body font-medium text-danger hover:bg-surface-2 transition-colors text-left"
                        >
                          <LogOut size={18} />
                          Sign out
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <p className="text-caption text-fg-muted px-3">
                          Sign in to manage orders and track shipments
                        </p>
                        <Link
                          href="/account/sign-in"
                          onClick={close}
                          className="flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-3 text-body font-medium text-accent-fg hover:opacity-95 transition-opacity"
                        >
                          <LogIn size={18} />
                          Sign in
                        </Link>
                        <Link
                          href="/account/register"
                          onClick={close}
                          className="flex items-center justify-center gap-2 rounded-lg border border-border px-4 py-2.5 text-body font-medium text-fg hover:bg-surface-2 transition-colors"
                        >
                          <UserPlus size={18} />
                          Create account
                        </Link>
                      </div>
                    )}
                  </div>
                </div>

                <div className="border-t border-border p-6 flex items-center justify-between">
                  <span className="text-body-sm text-fg-muted">Theme</span>
                  <ThemeToggle />
                </div>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
