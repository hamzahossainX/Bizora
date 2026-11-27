'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Boxes,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FolderTree,
  Images,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Mail,
  Package,
  Settings,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useAdminUiStore } from '@/stores/admin/ui-store';
import { toast } from '@/stores/admin/toast-store';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { StatusPill } from '@/components/admin/ui/StatusPill';
import { cn } from '@/lib/cn';

export interface NavGroup {
  heading?: string;
  items: {
    label: string;
    href: string;
    icon: React.ComponentType<{
      size?: number;
      className?: string;
      strokeWidth?: number;
      'aria-hidden'?: boolean | 'true' | 'false';
    }>;
  }[];
}

export const ADMIN_NAV_GROUPS: NavGroup[] = [
  {
    heading: 'Overview',
    items: [{ label: 'Dashboard', href: '/admin', icon: LayoutDashboard }],
  },
  {
    heading: 'Catalog',
    items: [
      { label: 'Products', href: '/admin/products', icon: Package },
      { label: 'Categories', href: '/admin/categories', icon: FolderTree },
      { label: 'Inventory', href: '/admin/inventory', icon: Boxes },
      { label: 'Media', href: '/admin/media', icon: Images },
    ],
  },
  {
    heading: 'Sales',
    items: [
      { label: 'Orders', href: '/admin/orders', icon: ShoppingBag },
      { label: 'Customers', href: '/admin/customers', icon: Users },
    ],
  },
  {
    heading: 'Storefront',
    items: [
      { label: 'Home page', href: '/admin/content/home', icon: LayoutTemplate },
      { label: 'Newsletter', href: '/admin/newsletter', icon: Mail },
    ],
  },
  {
    items: [{ label: 'Settings', href: '/admin/settings', icon: Settings }],
  },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();

  const staff = useStaffStore((s) => s.staff);
  const signOut = useStaffStore((s) => s.signOut);

  const sidebarCollapsed = useAdminUiStore((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useAdminUiStore((s) => s.setSidebarCollapsed);

  const handleSignOut = async () => {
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
    <aside
      className={cn(
        'sticky top-0 h-screen border-r border-border bg-surface flex flex-col justify-between transition-all duration-200 select-none shrink-0',
        sidebarCollapsed ? 'w-18' : 'w-64',
      )}
    >
      {/* Top Brand */}
      <div>
        <div
          className={cn(
            'flex h-16 items-center border-b border-border px-4 gap-2',
            sidebarCollapsed ? 'justify-center' : 'justify-between',
          )}
        >
          <Link
            href="/admin"
            className="flex items-center gap-2 font-display text-title font-semibold text-fg focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
          >
            <span>Aurelo</span>
            {!sidebarCollapsed && <Badge variant="accent">Admin</Badge>}
          </Link>

          {!sidebarCollapsed && (
            <IconButton
              aria-label="Collapse sidebar"
              onClick={() => setSidebarCollapsed(true)}
              className="h-8 w-8 text-fg-muted hover:text-fg"
            >
              <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
            </IconButton>
          )}
        </div>

        {/* Navigation list */}
        <nav aria-label="Admin" className="overflow-y-auto p-3 space-y-6 max-h-[calc(100vh-16rem)]">
          {ADMIN_NAV_GROUPS.map((group, groupIdx) => (
            <div key={groupIdx} className="space-y-1">
              {group.heading && !sidebarCollapsed && (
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
                    aria-current={active ? 'page' : undefined}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={cn(
                      'relative flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-body font-medium transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2',
                      active
                        ? 'bg-surface-2 text-fg before:absolute before:left-0 before:top-2 before:bottom-2 before:w-0.5 before:bg-accent before:rounded-r'
                        : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                      sidebarCollapsed && 'justify-center px-0',
                    )}
                  >
                    <Icon size={20} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
                    {!sidebarCollapsed && <span>{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Bottom Area */}
      <div className="border-t border-border p-3 space-y-3 bg-surface">
        {sidebarCollapsed ? (
          <div className="flex flex-col items-center gap-2">
            <IconButton
              aria-label="Expand sidebar"
              onClick={() => setSidebarCollapsed(false)}
              className="h-9 w-9 text-fg-muted hover:text-fg"
            >
              <ChevronRight size={18} strokeWidth={1.5} aria-hidden="true" />
            </IconButton>

            <Link
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              title="View store"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-fg-muted hover:bg-surface-2 hover:text-fg"
            >
              <ExternalLink size={18} strokeWidth={1.5} aria-hidden="true" />
            </Link>

            <IconButton
              aria-label="Sign out"
              onClick={handleSignOut}
              className="h-9 w-9 text-fg-muted hover:text-danger hover:bg-danger/10"
            >
              <LogOut size={18} strokeWidth={1.5} aria-hidden="true" />
            </IconButton>
          </div>
        ) : (
          <>
            <Link
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between rounded-md px-3 py-2 text-body text-fg-muted hover:bg-surface-2 hover:text-fg transition-colors"
            >
              <span className="flex items-center gap-2">
                <ExternalLink size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>View store</span>
              </span>
            </Link>

            {staff && (
              <div className="rounded-md border border-border bg-surface-2/40 p-2.5 space-y-1.5">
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
          </>
        )}
      </div>
    </aside>
  );
}
