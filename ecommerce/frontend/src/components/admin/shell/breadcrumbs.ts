export const BREADCRUMBS: Record<string, string> = {
  '/admin': 'Dashboard',
  '/admin/products': 'Products',
  '/admin/products/new': 'New Product',
  '/admin/categories': 'Categories',
  '/admin/inventory': 'Inventory',
  '/admin/media': 'Media Library',
  '/admin/orders': 'Orders',
  '/admin/customers': 'Customers',
  '/admin/content/home': 'Home Page',
  '/admin/newsletter': 'Newsletter',
  '/admin/settings': 'Settings',
};

export interface BreadcrumbItem {
  href: string;
  label: string;
}

export function getBreadcrumbs(pathname: string): BreadcrumbItem[] {
  const parts = pathname.split('?')[0].split('/').filter(Boolean);
  if (parts.length === 0 || parts[0] !== 'admin') {
    return [{ href: '/admin', label: 'Dashboard' }];
  }

  const crumbs: BreadcrumbItem[] = [];
  let currentPath = '';

  for (let i = 0; i < parts.length; i++) {
    currentPath += `/${parts[i]}`;
    const label = BREADCRUMBS[currentPath] || parts[i];
    crumbs.push({
      href: currentPath,
      label,
    });
  }

  return crumbs;
}
