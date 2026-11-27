import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OrderDetailView } from '@/components/admin/orders/OrderDetailView';
import { ConfirmHost, useConfirmStore } from '@/components/admin/ui/ConfirmDialog';
import {
  allowedStatuses,
  allowedPaymentStatuses,
  describeEvent,
  isFinal,
} from '@/lib/admin/orders';
import { adminApi } from '@/lib/admin/browser';
import { useMetaStore } from '@/stores/admin/meta-store';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useToastStore } from '@/stores/admin/toast-store';
import type { AdminMeta, AdminOrder } from '@/lib/admin/types';

const mockMeta: AdminMeta = {
  maxUploadBytes: 5242880,
  allowedImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxImagesPerProduct: 12,
  badges: [],
  orderStatusTransitions: {
    placed: ['processing', 'cancelled'],
    processing: ['shipped', 'cancelled'],
    shipped: ['delivered'],
    delivered: [],
    cancelled: [],
  },
  paymentStatusTransitions: {
    pending: ['paid'],
    paid: ['refunded'],
    refunded: [],
  },
};

const mockOrder: AdminOrder = {
  id: 'ord_100142',
  number: 'AUR-100142',
  status: 'processing',
  paymentStatus: 'pending',
  placedAt: '2026-11-15T14:30:00Z',
  email: 'sara@example.com',
  phone: '+8801711000000',
  shippingAddress: {
    firstName: 'Sara',
    lastName: 'Khan',
    line1: 'House 12, Road 5',
    line2: 'Dhanmondi',
    city: 'Dhaka',
    postalCode: '1209',
    countryCode: 'BD',
  },
  shippingMethod: {
    id: 'sm_std',
    label: 'Standard Delivery',
    price: { amount: 60, currency: 'BDT' },
  },
  paymentMethod: {
    id: 'pm_cod',
    label: 'Cash on delivery',
  },
  lines: [
    {
      id: 'line_01',
      productSlug: 'ondo-mug',
      productName: 'Ondo Mug',
      variantTitle: 'Speckled White',
      sku: 'ONDO-WHT',
      quantity: 2,
      unitPrice: { amount: 1200, currency: 'BDT' },
      lineTotal: { amount: 2400, currency: 'BDT' },
      image: null,
    },
  ],
  subtotal: { amount: 2400, currency: 'BDT' },
  shipping: { amount: 60, currency: 'BDT' },
  tax: { amount: 0, currency: 'BDT' },
  total: { amount: 2460, currency: 'BDT' },
  note: null,
  customerId: 'cust_001',
  staffNote: null,
  history: [
    {
      at: '2026-11-15T14:30:00Z',
      type: 'placed',
      from: null,
      to: 'placed',
      by: null,
      note: null,
    },
    {
      at: '2026-11-15T15:00:00Z',
      type: 'status',
      from: 'placed',
      to: 'processing',
      by: 'Rahim Uddin',
      note: null,
    },
  ],
  updatedAt: '2026-11-15T15:00:00Z',
};

describe('AD-16 Order Detail', () => {
  beforeEach(() => {
    cleanup();
    useConfirmStore.setState({ options: null, resolver: null });
    useToastStore.setState({ toasts: [] });
    useMetaStore.setState({ meta: mockMeta, loading: false, error: null });
    useStaffStore.setState({
      staff: {
        id: 'stf_admin',
        email: 'admin@aurelo.test',
        name: 'Aurelo Admin',
        role: 'admin',
        lastSignInAt: '2026-01-01T00:00:00Z',
      },
      status: 'signed-in',
    });
    vi.restoreAllMocks();
  });

  it('allowedStatuses, allowedPaymentStatuses, describeEvent, and isFinal pure logic', () => {
    expect(allowedStatuses({ status: 'processing' }, mockMeta)).toEqual(['shipped', 'cancelled']);
    expect(allowedStatuses({ status: 'delivered' }, mockMeta)).toEqual([]);

    expect(allowedPaymentStatuses({ paymentStatus: 'pending' }, mockMeta)).toEqual(['paid']);
    expect(allowedPaymentStatuses({ paymentStatus: 'refunded' }, mockMeta)).toEqual([]);

    expect(
      describeEvent({
        type: 'status',
        from: 'placed',
        to: 'processing',
        by: 'Rahim Uddin',
      }),
    ).toBe('Status changed from Placed to Processing by Rahim Uddin');

    expect(describeEvent({ type: 'placed', from: null, to: 'placed', by: null })).toBe(
      'Placed by Customer',
    );

    expect(isFinal({ status: 'delivered', paymentStatus: 'refunded' }, mockMeta)).toBe(true);
    expect(isFinal({ status: 'processing', paymentStatus: 'pending' }, mockMeta)).toBe(false);
  });

  it('Detail of mocked processing/pending order: selects, choose Shipped, updates order and toasts', async () => {
    vi.spyOn(adminApi.orders, 'get').mockResolvedValue(mockOrder);
    const updateSpy = vi.spyOn(adminApi.orders, 'update').mockResolvedValue({
      ...mockOrder,
      status: 'shipped',
      updatedAt: '2026-11-15T16:00:00Z',
    });

    render(
      <>
        <ConfirmHost />
        <OrderDetailView number="AUR-100142" />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Order AUR-100142' })).toBeInTheDocument();
    });

    const statusSelect = screen.getByLabelText('Order Status');
    const options = within(statusSelect).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'Processing (current)',
      'Shipped',
      'Cancelled',
    ]);

    // Choose Shipped
    fireEvent.change(statusSelect, { target: { value: 'shipped' } });

    const updateBtn = screen.getByRole('button', { name: 'Update order' });
    expect(updateBtn).not.toBeDisabled();

    fireEvent.click(updateBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'AUR-100142',
        { status: 'shipped' },
        '2026-11-15T15:00:00Z',
      );
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Order updated')).toBe(true);
    });
  });

  it('Choose Cancelled opens confirm dialog; confirming calls update with status cancelled', async () => {
    vi.spyOn(adminApi.orders, 'get').mockResolvedValue(mockOrder);
    const updateSpy = vi.spyOn(adminApi.orders, 'update').mockResolvedValue({
      ...mockOrder,
      status: 'cancelled',
      updatedAt: '2026-11-15T16:30:00Z',
    });

    render(
      <>
        <ConfirmHost />
        <OrderDetailView number="AUR-100142" />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Order AUR-100142' })).toBeInTheDocument();
    });

    const statusSelect = screen.getByLabelText('Order Status');
    fireEvent.change(statusSelect, { target: { value: 'cancelled' } });

    const updateBtn = screen.getByRole('button', { name: 'Update order' });
    fireEvent.click(updateBtn);

    // Confirm dialog should appear
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText('Cancel this order?')).toBeInTheDocument();
    });

    const confirmBtn = within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Cancel order',
    });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'AUR-100142',
        { status: 'cancelled' },
        '2026-11-15T15:00:00Z',
      );
    });
  });

  it('delivered + refunded order shows "This order is complete. No further changes."', async () => {
    const finalOrder: AdminOrder = {
      ...mockOrder,
      status: 'delivered',
      paymentStatus: 'refunded',
    };
    vi.spyOn(adminApi.orders, 'get').mockResolvedValue(finalOrder);

    render(
      <>
        <ConfirmHost />
        <OrderDetailView number="AUR-100142" />
      </>,
    );

    await waitFor(() => {
      expect(
        screen.getByText('This order is complete. No further changes.'),
      ).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: 'Update order' })).toBeNull();
  });

  it('guest order displays "Guest checkout"; viewer role displays no "Update order" button', async () => {
    const guestOrder: AdminOrder = {
      ...mockOrder,
      customerId: null,
    };
    vi.spyOn(adminApi.orders, 'get').mockResolvedValue(guestOrder);

    // Set viewer role
    useStaffStore.setState({
      staff: {
        id: 'stf_viewer',
        email: 'viewer@aurelo.test',
        name: 'Aurelo Viewer',
        role: 'viewer',
        lastSignInAt: '2026-01-01T00:00:00Z',
      },
      status: 'signed-in',
    });

    render(
      <>
        <ConfirmHost />
        <OrderDetailView number="AUR-100142" />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByText('Guest checkout')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: 'Update order' })).toBeNull();
  });
});
