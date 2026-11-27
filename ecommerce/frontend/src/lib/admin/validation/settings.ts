export function percentToBps(percentStr: string): number {
  const parsed = parseFloat(percentStr);
  if (isNaN(parsed)) return 0;
  return Math.round(parsed * 100);
}

export function bpsToPercent(bps: number): string {
  if (typeof bps !== 'number' || isNaN(bps)) return '0';
  const val = Number((bps / 100).toFixed(2));
  return String(val);
}

export interface StoreFormValues {
  name: string;
  tagline: string;
  supportEmail: string;
  vatRate: string;
  vatLabel: string;
  maxQuantityPerLine: number | string;
  freeShippingEnabled: boolean;
  freeShippingThreshold: number | string;
}

export interface SettingsValidationResult {
  ok: boolean;
  errors: Record<string, string>;
  messages: string[];
}

export function validateStore(values: StoreFormValues): SettingsValidationResult {
  const errors: Record<string, string> = {};
  const messages: string[] = [];

  const addError = (field: string, msg: string) => {
    errors[field] = msg;
    messages.push(msg);
  };

  if (!values.name || !values.name.trim()) {
    addError('name', 'Enter the store name.');
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!values.supportEmail || !emailRegex.test(values.supportEmail.trim())) {
    addError('supportEmail', 'Enter a valid email address.');
  }

  const rate = parseFloat(values.vatRate);
  if (isNaN(rate) || rate < 0 || rate > 100) {
    addError('vatRate', 'Use a rate between 0 and 100.');
  }

  const maxQty =
    typeof values.maxQuantityPerLine === 'string'
      ? parseInt(values.maxQuantityPerLine, 10)
      : values.maxQuantityPerLine;
  if (isNaN(maxQty) || maxQty < 1 || maxQty > 100) {
    addError('maxQuantityPerLine', 'Use a number from 1 to 100.');
  }

  if (values.freeShippingEnabled) {
    const thresh =
      typeof values.freeShippingThreshold === 'string'
        ? parseFloat(values.freeShippingThreshold)
        : values.freeShippingThreshold;
    if (isNaN(thresh) || thresh <= 0) {
      addError('freeShippingThreshold', 'Enter an amount above 0.');
    }
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    messages,
  };
}

export interface ShippingMethodFormValues {
  id?: string;
  label: string;
  description: string;
  price: number | string; // taka
  freeOverThreshold: boolean;
  estimatedDays: {
    min: number | string;
    max: number | string;
  };
  isActive: boolean;
}

export function validateShippingMethod(
  values: ShippingMethodFormValues,
  isCreate: boolean,
): SettingsValidationResult {
  const errors: Record<string, string> = {};
  const messages: string[] = [];

  const addError = (field: string, msg: string) => {
    errors[field] = msg;
    messages.push(msg);
  };

  if (isCreate) {
    const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
    if (!values.id || !slugRegex.test(values.id)) {
      addError('id', 'Use lower-case letters, numbers and dashes.');
    }
  }

  if (!values.label || !values.label.trim()) {
    addError('label', 'Enter a label.');
  }

  const priceNum =
    typeof values.price === 'string' ? parseFloat(values.price) : values.price;
  if (isNaN(priceNum) || priceNum < 0) {
    addError('price', 'Enter a price of 0 or more.');
  }

  const minDays =
    typeof values.estimatedDays.min === 'string'
      ? parseInt(values.estimatedDays.min, 10)
      : values.estimatedDays.min;
  const maxDays =
    typeof values.estimatedDays.max === 'string'
      ? parseInt(values.estimatedDays.max, 10)
      : values.estimatedDays.max;

  if (isNaN(minDays) || minDays < 0) {
    addError('estimatedDays.min', 'Enter valid min days.');
  }
  if (isNaN(maxDays) || maxDays < 0) {
    addError('estimatedDays.max', 'Enter valid max days.');
  }
  if (!isNaN(minDays) && !isNaN(maxDays) && maxDays < minDays) {
    addError('estimatedDays.max', 'Max days must be at least the min days.');
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    messages,
  };
}
