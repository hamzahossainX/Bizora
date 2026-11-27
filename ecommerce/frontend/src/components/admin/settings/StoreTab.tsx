'use client';

import * as React from 'react';
import { SectionCard } from '@/components/admin/ui/SectionCard';
import { KeyValueList } from '@/components/admin/ui/KeyValueList';
import { Banner } from '@/components/admin/ui/Banner';
import { UnsavedChangesBar } from '@/components/admin/ui/UnsavedChangesBar';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Switch } from '@/components/admin/ui/Switch';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { isApiError } from '@/lib/api/errors';
import { toast } from '@/stores/admin/toast-store';
import { toMajor, toMinor } from '@/lib/admin/validation/product';
import {
  bpsToPercent,
  percentToBps,
  validateStore,
  type StoreFormValues,
} from '@/lib/admin/validation/settings';
import type { AdminSettings } from '@/lib/admin/types';

export interface StoreTabProps {
  settings: AdminSettings;
  onUpdate: (newSettings: AdminSettings) => void;
  disabled?: boolean;
}

export function StoreTab({ settings, onUpdate, disabled = false }: StoreTabProps) {
  const store = settings.store;

  const [name, setName] = React.useState(store.name);
  const [tagline, setTagline] = React.useState(store.tagline);
  const [supportEmail, setSupportEmail] = React.useState(store.supportEmail);
  const [vatLabel, setVatLabel] = React.useState(store.taxLabel);
  const [vatRate, setVatRate] = React.useState(bpsToPercent(store.taxRateBps));
  const [maxQuantity, setMaxQuantity] = React.useState(String(store.maxQuantityPerLine));
  const [freeShippingEnabled, setFreeShippingEnabled] = React.useState(
    Boolean(store.freeShippingThreshold),
  );
  const [freeShippingThreshold, setFreeShippingThreshold] = React.useState(
    store.freeShippingThreshold ? String(toMajor(store.freeShippingThreshold.amount)) : '5000',
  );

  const [initialValues, setInitialValues] = React.useState<StoreFormValues>(() => ({
    name: store.name,
    tagline: store.tagline,
    supportEmail: store.supportEmail,
    vatLabel: store.taxLabel,
    vatRate: bpsToPercent(store.taxRateBps),
    maxQuantityPerLine: store.maxQuantityPerLine,
    freeShippingEnabled: Boolean(store.freeShippingThreshold),
    freeShippingThreshold: store.freeShippingThreshold
      ? String(toMajor(store.freeShippingThreshold.amount))
      : '5000',
  }));

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [staleCurrent, setStaleCurrent] = React.useState<AdminSettings | null>(null);

  React.useEffect(() => {
    setName(settings.store.name);
    setTagline(settings.store.tagline);
    setSupportEmail(settings.store.supportEmail);
    setVatLabel(settings.store.taxLabel);
    setVatRate(bpsToPercent(settings.store.taxRateBps));
    setMaxQuantity(String(settings.store.maxQuantityPerLine));
    setFreeShippingEnabled(Boolean(settings.store.freeShippingThreshold));
    setFreeShippingThreshold(
      settings.store.freeShippingThreshold
        ? String(toMajor(settings.store.freeShippingThreshold.amount))
        : '5000',
    );
    setInitialValues({
      name: settings.store.name,
      tagline: settings.store.tagline,
      supportEmail: settings.store.supportEmail,
      vatLabel: settings.store.taxLabel,
      vatRate: bpsToPercent(settings.store.taxRateBps),
      maxQuantityPerLine: settings.store.maxQuantityPerLine,
      freeShippingEnabled: Boolean(settings.store.freeShippingThreshold),
      freeShippingThreshold: settings.store.freeShippingThreshold
        ? String(toMajor(settings.store.freeShippingThreshold.amount))
        : '5000',
    });
  }, [settings]);

  const currentValues: StoreFormValues = React.useMemo(
    () => ({
      name,
      tagline,
      supportEmail,
      vatLabel,
      vatRate,
      maxQuantityPerLine: maxQuantity,
      freeShippingEnabled,
      freeShippingThreshold,
    }),
    [
      name,
      tagline,
      supportEmail,
      vatLabel,
      vatRate,
      maxQuantity,
      freeShippingEnabled,
      freeShippingThreshold,
    ],
  );

  const isDirty = React.useMemo(() => {
    return JSON.stringify(currentValues) !== JSON.stringify(initialValues);
  }, [currentValues, initialValues]);

  const handleSave = async (overrideUpdatedAt?: string) => {
    if (disabled || saving) return;

    const validation = validateStore(currentValues);
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSaving(true);

    try {
      const expectedUpdatedAt =
        overrideUpdatedAt || staleCurrent?.updatedAt || settings.updatedAt;

      const freeThresholdMoney = freeShippingEnabled
        ? {
            amount: toMinor(parseFloat(freeShippingThreshold)),
            currency: store.currency,
          }
        : null;

      const res = await adminApi.settings.updateStore({
        name,
        tagline,
        supportEmail,
        taxLabel: vatLabel,
        taxRateBps: percentToBps(vatRate),
        maxQuantityPerLine: parseInt(maxQuantity, 10),
        freeShippingThreshold: freeThresholdMoney,
        expectedUpdatedAt,
      });

      toast('Settings saved', { variant: 'success' });
      onUpdate(res);
      setStaleCurrent(null);
    } catch (err) {
      if (isApiError(err)) {
        if (err.code === 'STALE_WRITE') {
          const current = (err.details as Record<string, unknown> | undefined)?.current as
            | AdminSettings
            | undefined;
          if (current) {
            setStaleCurrent(current);
          }
        } else if (err.fields) {
          const fieldMap: Record<string, string> = {};
          for (const [k, v] of Object.entries(err.fields)) {
            fieldMap[k] = Array.isArray(v) ? v[0] : String(v);
          }
          setErrors(fieldMap);
        } else {
          toast(toAdminMessage(err), { variant: 'danger' });
        }
      } else {
        toast(toAdminMessage(err), { variant: 'danger' });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    setName(initialValues.name);
    setTagline(initialValues.tagline);
    setSupportEmail(initialValues.supportEmail);
    setVatLabel(initialValues.vatLabel);
    setVatRate(initialValues.vatRate);
    setMaxQuantity(String(initialValues.maxQuantityPerLine));
    setFreeShippingEnabled(initialValues.freeShippingEnabled);
    setFreeShippingThreshold(String(initialValues.freeShippingThreshold));
    setErrors({});
  };

  return (
    <div className="space-y-6">
      {staleCurrent && (
        <Banner
          tone="warning"
          action={
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  onUpdate(staleCurrent);
                  setStaleCurrent(null);
                }}
              >
                Load latest
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleSave(staleCurrent.updatedAt)}
              >
                Keep my changes
              </Button>
            </div>
          }
        >
          Someone else changed settings while you were editing. Review the latest version.
        </Banner>
      )}

      <SectionCard title="Store profile" description="Basic details of the shop.">
        <div className="space-y-4 max-w-2xl">
          <div>
            <label htmlFor="field-store-name" className="mb-1 block text-small font-medium text-fg">
              Store name
            </label>
            <Input
              id="field-store-name"
              value={name}
              disabled={disabled}
              aria-invalid={Boolean(errors['name'])}
              onChange={(e) => setName(e.target.value)}
            />
            {errors['name'] && <p className="mt-1 text-small text-danger">{errors['name']}</p>}
          </div>

          <div>
            <label htmlFor="field-store-tagline" className="mb-1 block text-small font-medium text-fg">
              Tagline
            </label>
            <Input
              id="field-store-tagline"
              value={tagline}
              disabled={disabled}
              onChange={(e) => setTagline(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="field-store-support-email" className="mb-1 block text-small font-medium text-fg">
              Support email
            </label>
            <Input
              id="field-store-support-email"
              type="email"
              value={supportEmail}
              disabled={disabled}
              aria-invalid={Boolean(errors['supportEmail'])}
              onChange={(e) => setSupportEmail(e.target.value)}
            />
            {errors['supportEmail'] && (
              <p className="mt-1 text-small text-danger">{errors['supportEmail']}</p>
            )}
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Tax & checkout" description="Tax rates and order limits.">
        <div className="space-y-4 max-w-2xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="field-store-vat-label" className="mb-1 block text-small font-medium text-fg">
                Tax label
              </label>
              <Input
                id="field-store-vat-label"
                value={vatLabel}
                disabled={disabled}
                onChange={(e) => setVatLabel(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="field-store-vat-rate" className="mb-1 block text-small font-medium text-fg">
                Tax rate (%)
              </label>
              <Input
                id="field-store-vat-rate"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={vatRate}
                disabled={disabled}
                aria-invalid={Boolean(errors['vatRate'])}
                onChange={(e) => setVatRate(e.target.value)}
              />
              {errors['vatRate'] && (
                <p className="mt-1 text-small text-danger">{errors['vatRate']}</p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="field-store-max-quantity" className="mb-1 block text-small font-medium text-fg">
              Max quantity per item
            </label>
            <Input
              id="field-store-max-quantity"
              type="number"
              min="1"
              max="100"
              value={maxQuantity}
              disabled={disabled}
              aria-invalid={Boolean(errors['maxQuantityPerLine'])}
              onChange={(e) => setMaxQuantity(e.target.value)}
            />
            {errors['maxQuantityPerLine'] && (
              <p className="mt-1 text-small text-danger">{errors['maxQuantityPerLine']}</p>
            )}
          </div>

          <div className="rounded-md border border-border p-4 space-y-3">
            <Switch
              id="field-store-free-toggle"
              label="Offer free standard delivery"
              checked={freeShippingEnabled}
              disabled={disabled}
              onCheckedChange={setFreeShippingEnabled}
            />

            {freeShippingEnabled && (
              <div className="pt-2">
                <label
                  htmlFor="field-store-free-threshold"
                  className="mb-1 block text-small font-medium text-fg"
                >
                  Free delivery threshold (BDT)
                </label>
                <Input
                  id="field-store-free-threshold"
                  type="number"
                  min="0"
                  step="1"
                  value={freeShippingThreshold}
                  disabled={disabled}
                  aria-invalid={Boolean(errors['freeShippingThreshold'])}
                  onChange={(e) => setFreeShippingThreshold(e.target.value)}
                />
                {errors['freeShippingThreshold'] && (
                  <p className="mt-1 text-small text-danger">{errors['freeShippingThreshold']}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Regional standards" description="Read-only store localisation settings.">
        <div className="max-w-2xl">
          <KeyValueList
            items={[
              { label: 'Currency', value: store.currency, mono: true },
              { label: 'Locale', value: store.locale, mono: true },
              {
                label: 'Countries',
                value: settings.countries.map((c) => c.name).join(', ') || 'Bangladesh',
              },
            ]}
          />
        </div>
      </SectionCard>

      <UnsavedChangesBar
        dirty={isDirty && !disabled}
        saving={saving}
        onSave={() => handleSave()}
        onDiscard={handleDiscard}
      />
    </div>
  );
}
