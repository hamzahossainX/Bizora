export type StatusKind = 'order' | 'payment' | 'stock' | 'active' | 'account' | 'role';

export type StatusVariant = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export interface StatusPillResult {
  variant: StatusVariant;
  label: string;
}

export function statusPill(kind: StatusKind, value: string | boolean): StatusPillResult {
  if (kind === 'order') {
    switch (value) {
      case 'placed':
        return { variant: 'neutral', label: 'Placed' };
      case 'processing':
        return { variant: 'warning', label: 'Processing' };
      case 'shipped':
        return { variant: 'accent', label: 'Shipped' };
      case 'delivered':
        return { variant: 'success', label: 'Delivered' };
      case 'cancelled':
        return { variant: 'danger', label: 'Cancelled' };
      default:
        return { variant: 'neutral', label: String(value) };
    }
  }

  if (kind === 'payment') {
    switch (value) {
      case 'pending':
        return { variant: 'warning', label: 'Payment pending' };
      case 'paid':
        return { variant: 'success', label: 'Paid' };
      case 'refunded':
        return { variant: 'neutral', label: 'Refunded' };
      default:
        return { variant: 'neutral', label: String(value) };
    }
  }

  if (kind === 'stock') {
    switch (value) {
      case 'in_stock':
        return { variant: 'success', label: 'In stock' };
      case 'low_stock':
        return { variant: 'warning', label: 'Low stock' };
      case 'out_of_stock':
        return { variant: 'danger', label: 'Out of stock' };
      default:
        return { variant: 'neutral', label: String(value) };
    }
  }

  if (kind === 'active') {
    const isActive = value === true || value === 'active' || value === 'true';
    if (isActive) {
      return { variant: 'success', label: 'Active' };
    }
    return { variant: 'neutral', label: 'Archived' };
  }

  if (kind === 'account') {
    const isAccActive = value === true || value === 'active' || value === 'true';
    if (isAccActive) {
      return { variant: 'success', label: 'Active' };
    }
    return { variant: 'danger', label: 'Disabled' };
  }

  if (kind === 'role') {
    switch (value) {
      case 'admin':
        return { variant: 'accent', label: 'Admin' };
      case 'viewer':
        return { variant: 'neutral', label: 'Viewer' };
      default:
        return { variant: 'neutral', label: String(value) };
    }
  }

  return { variant: 'neutral', label: String(value) };
}
