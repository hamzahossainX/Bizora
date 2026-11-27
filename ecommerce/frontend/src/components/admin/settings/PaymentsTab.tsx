'use client';

import * as React from 'react';
import { SectionCard } from '@/components/admin/ui/SectionCard';
import { Switch } from '@/components/admin/ui/Switch';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { isApiError } from '@/lib/api/errors';
import { toast } from '@/stores/admin/toast-store';
import type { AdminSettings } from '@/lib/admin/types';

export interface PaymentsTabProps {
  settings: AdminSettings;
  onUpdate: (newSettings: AdminSettings) => void;
  disabled?: boolean;
}

export function PaymentsTab({ settings, onUpdate, disabled = false }: PaymentsTabProps) {
  const handleToggleEnabled = async (id: string, currentEnabled: boolean) => {
    if (disabled) return;

    const nextEnabled = !currentEnabled;
    const previousMethods = settings.paymentMethods;
    const optimisticMethods = settings.paymentMethods.map((m) =>
      m.id === id ? { ...m, enabled: nextEnabled } : m,
    );
    onUpdate({ ...settings, paymentMethods: optimisticMethods });

    try {
      const res = await adminApi.settings.setPaymentEnabled(id, nextEnabled);
      onUpdate(res);
    } catch (err) {
      // Rollback
      onUpdate({ ...settings, paymentMethods: previousMethods });
      if (isApiError(err) && err.code === 'LAST_PAYMENT_METHOD') {
        toast('Keep at least one payment method enabled.', { variant: 'danger' });
      } else {
        toast(toAdminMessage(err), { variant: 'danger' });
      }
    }
  };

  return (
    <div className="space-y-6">
      <SectionCard
        title="Payment methods"
        description="Available payment options for customers at checkout."
      >
        <div className="divide-y divide-border rounded-md border border-border">
          {settings.paymentMethods.map((m) => (
            <div key={m.id} className="flex items-center justify-between p-4">
              <div className="space-y-0.5">
                <p className="font-medium text-fg">{m.label}</p>
                <p className="text-body-sm text-fg-muted">{m.description}</p>
              </div>

              <div>
                <Switch
                  aria-label={`Toggle ${m.label}`}
                  checked={m.enabled}
                  disabled={disabled}
                  onCheckedChange={() => handleToggleEnabled(m.id, m.enabled)}
                />
              </div>
            </div>
          ))}
        </div>

        <p className="text-caption text-fg-muted mt-4">
          New payment providers are added by the developer.
        </p>
      </SectionCard>
    </div>
  );
}
