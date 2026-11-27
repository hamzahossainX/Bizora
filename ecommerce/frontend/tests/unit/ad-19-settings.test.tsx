import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsView } from '@/components/admin/settings/SettingsView';
import {
  percentToBps,
  bpsToPercent,
  validateStore,
  validateShippingMethod,
} from '@/lib/admin/validation/settings';
import { adminApi } from '@/lib/admin/browser';
import { ApiError } from '@/lib/api/errors';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useToastStore } from '@/stores/admin/toast-store';
import type { AdminSettings } from '@/lib/admin/types';

// Mock next/navigation
const mockReplace = vi.fn();
let currentTabQuery = 'store';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: (url: string) => {
      mockReplace(url);
      const urlObj = new URL(url, 'http://localhost');
      currentTabQuery = urlObj.searchParams.get('tab') || 'store';
    },
  }),
  useSearchParams: () => ({
    get: (key: string) => (key === 'tab' ? currentTabQuery : null),
    toString: () => `tab=${currentTabQuery}`,
  }),
}));

const mockSettings: AdminSettings = {
  store: {
    name: 'Aurelo',
    tagline: 'Objects for slow living',
    supportEmail: 'help@aurelo.test',
    currency: 'BDT',
    locale: 'en-BD',
    taxRateBps: 500,
    taxLabel: 'VAT',
    maxQuantityPerLine: 10,
    freeShippingThreshold: { amount: 500000, currency: 'BDT' },
  },
  shippingMethods: [
    {
      id: 'standard',
      label: 'Standard delivery',
      description: '3–5 working days',
      price: { amount: 8000, currency: 'BDT' },
      freeOverThreshold: true,
      estimatedDays: { min: 3, max: 5 },
      isActive: true,
      position: 0,
    },
    {
      id: 'express',
      label: 'Express delivery',
      description: '1–2 working days',
      price: { amount: 15000, currency: 'BDT' },
      freeOverThreshold: false,
      estimatedDays: { min: 1, max: 2 },
      isActive: true,
      position: 1,
    },
  ],
  paymentMethods: [
    {
      id: 'cod',
      label: 'Cash on delivery',
      description: 'Pay when your order arrives.',
      enabled: true,
      position: 0,
    },
  ],
  countries: [{ code: 'BD', name: 'Bangladesh' }],
  updatedAt: '2026-11-27T10:00:00Z',
};

describe('AD-19 Settings', () => {
  beforeEach(() => {
    cleanup();
    currentTabQuery = 'store';
    useToastStore.setState({ toasts: [] });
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

  it('converts between percent and bps accurately', () => {
    expect(percentToBps('5.25')).toBe(525);
    expect(bpsToPercent(525)).toBe('5.25');
    expect(percentToBps('5')).toBe(500);
    expect(bpsToPercent(500)).toBe('5');
    expect(percentToBps('7.5')).toBe(750);
    expect(bpsToPercent(750)).toBe('7.5');
  });

  it('Store tab filled from mock ("Aurelo", VAT rate "5"); change rate to "7.5" + save → updateStore with taxRateBps: 750 and expectedUpdatedAt', async () => {
    vi.spyOn(adminApi.settings, 'get').mockResolvedValue(mockSettings);
    const updateSpy = vi.spyOn(adminApi.settings, 'updateStore').mockResolvedValue({
      ...mockSettings,
      store: {
        ...mockSettings.store,
        taxRateBps: 750,
      },
      updatedAt: '2026-11-27T10:05:00Z',
    });

    render(<SettingsView />);

    await waitFor(() => {
      expect(screen.getByDisplayValue('Aurelo')).toBeInTheDocument();
      expect(screen.getByDisplayValue('5')).toBeInTheDocument();
    });

    const vatRateInput = screen.getByDisplayValue('5');
    fireEvent.change(vatRateInput, { target: { value: '7.5' } });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^save$/i })).toBeInTheDocument();
    });

    const saveButton = screen.getByRole('button', { name: /^save$/i });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          taxRateBps: 750,
          expectedUpdatedAt: '2026-11-27T10:00:00Z',
        }),
      );
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Settings saved')).toBe(true);
    });
  });

  it('Delivery tab: rows "Standard delivery", "Express delivery"; "Add delivery method" → label "Pickup" → ID "pickup"; max 1 min 2 → "Max days must be at least the min days."', async () => {
    currentTabQuery = 'delivery';
    vi.spyOn(adminApi.settings, 'get').mockResolvedValue(mockSettings);
    const createSpy = vi.spyOn(adminApi.settings, 'createShippingMethod');

    render(<SettingsView />);

    await waitFor(() => {
      expect(screen.getByText('Standard delivery')).toBeInTheDocument();
      expect(screen.getByText('Express delivery')).toBeInTheDocument();
    });

    const addBtn = screen.getByRole('button', { name: /add delivery method/i });
    fireEvent.click(addBtn);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    const labelInput = screen.getByLabelText(/^label$/i);
    const idInput = screen.getByLabelText(/^id slug$/i);

    fireEvent.change(labelInput, { target: { value: 'Pickup' } });
    expect(idInput).toHaveValue('pickup');

    const minDaysInput = screen.getByLabelText(/^min days$/i);
    const maxDaysInput = screen.getByLabelText(/^max days$/i);

    fireEvent.change(minDaysInput, { target: { value: '2' } });
    fireEvent.change(maxDaysInput, { target: { value: '1' } });

    const saveBtn = within(screen.getByRole('dialog')).getByRole('button', { name: /^save$/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(screen.getByText('Max days must be at least the min days.')).toBeInTheDocument();
    });

    expect(createSpy).not.toHaveBeenCalled();
  });

  it('Switching off the last active method with a rejecting LAST_SHIPPING_METHOD → toast text and the switch back on', async () => {
    currentTabQuery = 'delivery';
    vi.spyOn(adminApi.settings, 'get').mockResolvedValue(mockSettings);
    vi.spyOn(adminApi.settings, 'updateShippingMethod').mockRejectedValue(
      new ApiError(409, 'LAST_SHIPPING_METHOD', 'Keep at least one active delivery method.'),
    );

    render(<SettingsView />);

    await waitFor(() => {
      expect(screen.getByLabelText('Toggle active for Standard delivery')).toBeInTheDocument();
    });

    const standardSwitch = screen.getByLabelText('Toggle active for Standard delivery');
    expect(standardSwitch).toHaveAttribute('data-state', 'checked');

    fireEvent.click(standardSwitch);

    await waitFor(() => {
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Keep at least one active delivery method.')).toBe(true);
      expect(standardSwitch).toHaveAttribute('data-state', 'checked');
    });
  });

  it('Payments: toggling "Cash on delivery" off with rejection LAST_PAYMENT_METHOD → toast "Keep at least one payment method enabled." and the switch is checked again', async () => {
    currentTabQuery = 'payments';
    vi.spyOn(adminApi.settings, 'get').mockResolvedValue(mockSettings);
    vi.spyOn(adminApi.settings, 'setPaymentEnabled').mockRejectedValue(
      new ApiError(409, 'LAST_PAYMENT_METHOD', 'Keep at least one payment method enabled.'),
    );

    render(<SettingsView />);

    await waitFor(() => {
      expect(screen.getByLabelText('Toggle Cash on delivery')).toBeInTheDocument();
    });

    const codSwitch = screen.getByLabelText('Toggle Cash on delivery');
    expect(codSwitch).toHaveAttribute('data-state', 'checked');

    fireEvent.click(codSwitch);

    await waitFor(() => {
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Keep at least one payment method enabled.')).toBe(true);
      expect(codSwitch).toHaveAttribute('data-state', 'checked');
    });
  });
});
