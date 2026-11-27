'use client';

import * as React from 'react';
import { Drawer } from '@/components/admin/ui/Drawer';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Switch } from '@/components/admin/ui/Switch';
import { slugify, toMajor, toMinor } from '@/lib/admin/validation/product';
import {
  validateShippingMethod,
  type ShippingMethodFormValues,
} from '@/lib/admin/validation/settings';
import type { AdminSettings } from '@/lib/admin/types';

export type ShippingMethodItem = AdminSettings['shippingMethods'][number];

export interface ShippingMethodDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  method: ShippingMethodItem | null;
  onSave: (values: ShippingMethodFormValues, isCreate: boolean) => Promise<void>;
  disabled?: boolean;
}

export function ShippingMethodDrawer({
  open,
  onOpenChange,
  method,
  onSave,
  disabled = false,
}: ShippingMethodDrawerProps) {
  const isCreate = !method;

  const [id, setId] = React.useState('');
  const [idEditedManually, setIdEditedManually] = React.useState(false);
  const [label, setLabel] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [price, setPrice] = React.useState('0');
  const [freeOverThreshold, setFreeOverThreshold] = React.useState(true);
  const [minDays, setMinDays] = React.useState('3');
  const [maxDays, setMaxDays] = React.useState('5');
  const [isActive, setIsActive] = React.useState(true);

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (method) {
      setId(method.id);
      setIdEditedManually(true);
      setLabel(method.label);
      setDescription(method.description);
      setPrice(String(toMajor(method.price.amount)));
      setFreeOverThreshold(method.freeOverThreshold);
      setMinDays(String(method.estimatedDays.min));
      setMaxDays(String(method.estimatedDays.max));
      setIsActive(method.isActive);
    } else {
      setId('');
      setIdEditedManually(false);
      setLabel('');
      setDescription('');
      setPrice('0');
      setFreeOverThreshold(true);
      setMinDays('3');
      setMaxDays('5');
      setIsActive(true);
    }
    setErrors({});
  }, [method, open]);

  const handleLabelChange = (val: string) => {
    setLabel(val);
    if (isCreate && !idEditedManually) {
      setId(slugify(val));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled || saving) return;

    const values: ShippingMethodFormValues = {
      id: isCreate ? id : method?.id,
      label,
      description,
      price,
      freeOverThreshold,
      estimatedDays: {
        min: minDays,
        max: maxDays,
      },
      isActive,
    };

    const validation = validateShippingMethod(values, isCreate);
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      await onSave(values, isCreate);
      onOpenChange(false);
    } catch (err: unknown) {
      // Errors handled by caller or displayed
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isCreate ? 'Add delivery method' : 'Edit delivery method'}
      description="Configure shipping rates and delivery estimates."
      footer={
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={handleSubmit}
            disabled={disabled || saving}
          >
            {saving ? 'Saving...' : 'Save'}
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {isCreate && (
          <div>
            <label htmlFor="field-shipping-id" className="mb-1 block text-small font-medium text-fg">
              ID slug
            </label>
            <Input
              id="field-shipping-id"
              value={id}
              disabled={disabled}
              aria-invalid={Boolean(errors['id'])}
              onChange={(e) => {
                setId(e.target.value);
                setIdEditedManually(true);
              }}
            />
            {errors['id'] && <p className="mt-1 text-small text-danger">{errors['id']}</p>}
          </div>
        )}

        <div>
          <label htmlFor="field-shipping-label" className="mb-1 block text-small font-medium text-fg">
            Label
          </label>
          <Input
            id="field-shipping-label"
            value={label}
            disabled={disabled}
            aria-invalid={Boolean(errors['label'])}
            onChange={(e) => handleLabelChange(e.target.value)}
          />
          {errors['label'] && <p className="mt-1 text-small text-danger">{errors['label']}</p>}
        </div>

        <div>
          <label htmlFor="field-shipping-description" className="mb-1 block text-small font-medium text-fg">
            Description
          </label>
          <Input
            id="field-shipping-description"
            value={description}
            disabled={disabled}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="field-shipping-price" className="mb-1 block text-small font-medium text-fg">
            Price (BDT)
          </label>
          <Input
            id="field-shipping-price"
            type="number"
            min="0"
            step="1"
            value={price}
            disabled={disabled}
            aria-invalid={Boolean(errors['price'])}
            onChange={(e) => setPrice(e.target.value)}
          />
          {errors['price'] && <p className="mt-1 text-small text-danger">{errors['price']}</p>}
        </div>

        <div className="pt-2">
          <Switch
            id="field-shipping-free-over-threshold"
            label="Free when the order qualifies for free delivery"
            checked={freeOverThreshold}
            disabled={disabled}
            onCheckedChange={setFreeOverThreshold}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="field-shipping-min-days" className="mb-1 block text-small font-medium text-fg">
              Min days
            </label>
            <Input
              id="field-shipping-min-days"
              type="number"
              min="0"
              value={minDays}
              disabled={disabled}
              aria-invalid={Boolean(errors['estimatedDays.min'])}
              onChange={(e) => setMinDays(e.target.value)}
            />
            {errors['estimatedDays.min'] && (
              <p className="mt-1 text-small text-danger">{errors['estimatedDays.min']}</p>
            )}
          </div>

          <div>
            <label htmlFor="field-shipping-max-days" className="mb-1 block text-small font-medium text-fg">
              Max days
            </label>
            <Input
              id="field-shipping-max-days"
              type="number"
              min="0"
              value={maxDays}
              disabled={disabled}
              aria-invalid={Boolean(errors['estimatedDays.max'])}
              onChange={(e) => setMaxDays(e.target.value)}
            />
            {errors['estimatedDays.max'] && (
              <p className="mt-1 text-small text-danger">{errors['estimatedDays.max']}</p>
            )}
          </div>
        </div>

        <div className="pt-2">
          <Switch
            id="field-shipping-active"
            label="Active delivery method"
            checked={isActive}
            disabled={disabled}
            onCheckedChange={setIsActive}
          />
        </div>
      </form>
    </Drawer>
  );
}
