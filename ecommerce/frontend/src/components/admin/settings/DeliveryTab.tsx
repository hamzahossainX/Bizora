'use client';

import * as React from 'react';
import { Plus, Edit, Trash2 } from 'lucide-react';
import { SectionCard } from '@/components/admin/ui/SectionCard';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Switch } from '@/components/admin/ui/Switch';
import { useConfirm } from '@/components/admin/ui/ConfirmDialog';
import {
  ShippingMethodDrawer,
  type ShippingMethodItem,
} from './ShippingMethodDrawer';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { isApiError } from '@/lib/api/errors';
import { formatMoney } from '@/lib/format/money';
import { toast } from '@/stores/admin/toast-store';
import { toMinor } from '@/lib/admin/validation/product';
import type { ShippingMethodFormValues } from '@/lib/admin/validation/settings';
import type { AdminSettings } from '@/lib/admin/types';

export interface DeliveryTabProps {
  settings: AdminSettings;
  onUpdate: (newSettings: AdminSettings) => void;
  disabled?: boolean;
}

export function DeliveryTab({ settings, onUpdate, disabled = false }: DeliveryTabProps) {
  const { confirm } = useConfirm();
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [selectedMethod, setSelectedMethod] = React.useState<ShippingMethodItem | null>(null);

  const handleToggleActive = async (method: ShippingMethodItem, nextActive: boolean) => {
    if (disabled) return;

    // Optimistic update
    const previousMethods = settings.shippingMethods;
    const optimisticMethods = settings.shippingMethods.map((m) =>
      m.id === method.id ? { ...m, isActive: nextActive } : m,
    );
    onUpdate({ ...settings, shippingMethods: optimisticMethods });

    try {
      const res = await adminApi.settings.updateShippingMethod(method.id, {
        label: method.label,
        description: method.description,
        price: method.price,
        freeOverThreshold: method.freeOverThreshold,
        estimatedDays: method.estimatedDays,
        isActive: nextActive,
      });
      onUpdate(res);
    } catch (err) {
      // Rollback
      onUpdate({ ...settings, shippingMethods: previousMethods });
      if (isApiError(err) && err.code === 'LAST_SHIPPING_METHOD') {
        toast('Keep at least one active delivery method.', { variant: 'danger' });
      } else {
        toast(toAdminMessage(err), { variant: 'danger' });
      }
    }
  };

  const handleDelete = async (method: ShippingMethodItem) => {
    if (disabled) return;

    const ok = await confirm({
      title: `Delete ${method.label}?`,
      body: 'This delivery method will be removed from checkout. This cannot be undone.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;

    try {
      const res = await adminApi.settings.deleteShippingMethod(method.id);
      onUpdate(res);
      toast('Delivery method deleted', { variant: 'success' });
    } catch (err) {
      if (isApiError(err) && err.code === 'LAST_SHIPPING_METHOD') {
        toast('Keep at least one active delivery method.', { variant: 'danger' });
      } else {
        toast(toAdminMessage(err), { variant: 'danger' });
      }
    }
  };

  const handleDrawerSave = async (values: ShippingMethodFormValues, isCreate: boolean) => {
    const priceMinor = toMinor(
      typeof values.price === 'string' ? parseFloat(values.price) : values.price,
    );
    const minDays =
      typeof values.estimatedDays.min === 'string'
        ? parseInt(values.estimatedDays.min, 10)
        : values.estimatedDays.min;
    const maxDays =
      typeof values.estimatedDays.max === 'string'
        ? parseInt(values.estimatedDays.max, 10)
        : values.estimatedDays.max;

    if (isCreate) {
      const res = await adminApi.settings.createShippingMethod({
        id: values.id || '',
        label: values.label,
        description: values.description,
        price: {
          amount: priceMinor,
          currency: settings.store.currency,
        },
        freeOverThreshold: values.freeOverThreshold,
        estimatedDays: {
          min: minDays,
          max: maxDays,
        },
        isActive: values.isActive,
      });
      onUpdate(res);
      toast('Delivery method added', { variant: 'success' });
    } else if (selectedMethod) {
      const res = await adminApi.settings.updateShippingMethod(selectedMethod.id, {
        label: values.label,
        description: values.description,
        price: {
          amount: priceMinor,
          currency: settings.store.currency,
        },
        freeOverThreshold: values.freeOverThreshold,
        estimatedDays: {
          min: minDays,
          max: maxDays,
        },
        isActive: values.isActive,
      });
      onUpdate(res);
      toast('Delivery method saved', { variant: 'success' });
    }
  };

  return (
    <div className="space-y-6">
      <SectionCard
        title="Delivery methods"
        description="Shipping choices available to customers during checkout."
        actions={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled}
            onClick={() => {
              setSelectedMethod(null);
              setDrawerOpen(true);
            }}
          >
            <Plus size={14} className="mr-1" />
            <span>Add delivery method</span>
          </Button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-body border-collapse">
            <thead>
              <tr className="border-b border-border text-caption font-semibold uppercase tracking-wider text-fg-muted">
                <th className="py-3 px-4">Method</th>
                <th className="py-3 px-4">Price</th>
                <th className="py-3 px-4">Estimated time</th>
                <th className="py-3 px-4">Active</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {settings.shippingMethods.map((m) => (
                <tr key={m.id} className="hover:bg-surface-2/50 transition-colors">
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-fg">{m.label}</p>
                    {m.description && (
                      <p className="text-caption text-fg-muted">{m.description}</p>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="font-mono text-body-sm">{formatMoney(m.price)}</span>
                    {m.freeOverThreshold && (
                      <span className="block text-caption text-fg-muted">
                        Free over threshold
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-body-sm text-fg">
                    {m.estimatedDays.min}–{m.estimatedDays.max} days
                  </td>
                  <td className="py-3.5 px-4">
                    <Switch
                      aria-label={`Toggle active for ${m.label}`}
                      checked={m.isActive}
                      disabled={disabled}
                      onCheckedChange={(val) => handleToggleActive(m, val)}
                    />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <IconButton
                        aria-label={`Edit ${m.label}`}
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={() => {
                          setSelectedMethod(m);
                          setDrawerOpen(true);
                        }}
                      >
                        <Edit size={16} />
                      </IconButton>
                      <IconButton
                        aria-label={`Delete ${m.label}`}
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={() => handleDelete(m)}
                      >
                        <Trash2 size={16} />
                      </IconButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <ShippingMethodDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        method={selectedMethod}
        onSave={handleDrawerSave}
        disabled={disabled}
      />
    </div>
  );
}
