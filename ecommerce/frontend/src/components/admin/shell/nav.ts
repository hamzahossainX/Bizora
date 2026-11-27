import * as React from 'react';
import {
  Boxes,
  FolderTree,
  Images,
  LayoutDashboard,
  LayoutTemplate,
  Mail,
  Package,
  Settings,
  ShoppingBag,
  Users,
} from 'lucide-react';

export interface AdminNavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{
    size?: number;
    className?: string;
    strokeWidth?: number;
    'aria-hidden'?: boolean | 'true' | 'false';
  }>;
}

export interface NavGroup {
  heading?: string;
  items: AdminNavItem[];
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

export const ADMIN_NAV: AdminNavItem[] = ADMIN_NAV_GROUPS.flatMap((g) => g.items);
