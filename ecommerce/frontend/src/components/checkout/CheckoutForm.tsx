'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Truck, Lock, Banknote, CheckCircle2 } from 'lucide-react';
import { useCartStore } from '@/stores/cart-store';
import { useSessionStore } from '@/stores/session-store';
import { browserApi } from '@/lib/api/browser';
import { isApiError, toUserMessage } from '@/lib/api/errors';
import { formatMoney } from '@/lib/format/money';
import {
  CHECKOUT_FIELDS,
  emptyCheckoutValues,
  validateCheckout,
  validateField,
  toPlaceOrderBody,
  mapApiFieldErrors,
  type CheckoutFormValues,
} from '@/lib/checkout/validation';
import { createAttemptKeys } from '@/lib/checkout/idempotency';
import { Container } from '@/components/ui/Container';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import ShippingMethodPicker from './ShippingMethodPicker';
import PaymentMethodPicker from './PaymentMethodPicker';
import OrderSummary from './OrderSummary';
import type { StoreConfig, Quote } from '@/lib/api/types';
import { track } from '@/lib/analytics/tracker';

export interface CheckoutFormProps {
  store: StoreConfig;
}

export default function CheckoutForm({ store }: CheckoutFormProps) {
  const router = useRouter();
  const cart = useCartStore((s) => s.cart);
  const cartStatus = useCartStore((s) => s.status);
  const sessionUser = useSessionStore((s) => s.user);
  const sessionStatus = useSessionStore((s) => s.status);

  const [values, setValues] = React.useState<CheckoutFormValues>(() =>
    emptyCheckoutValues(store, sessionUser?.email ?? ''),
  );
  const [errors, setErrors] = React.useState<Partial<Record<keyof CheckoutFormValues, string>>>({});
  const [quote, setQuote] = React.useState<Quote | null>(null);
  const [quoteStatus, setQuoteStatus] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [submitting, setSubmitting] = React.useState(false);
  const [mobileSummaryOpen, setMobileSummaryOpen] = React.useState(false);
  const [banner, setBanner] = React.useState<null | {
    kind: 'price' | 'stock' | 'network' | 'error';
    message: string;
    lines?: string[];
  }>(null);

  const keys = React.useRef(createAttemptKeys());
  const summaryRef = React.useRef<HTMLDivElement>(null);

  // Checkout start (once per mount, only with a non-empty cart).
  const checkoutTracked = React.useRef(false);
  React.useEffect(() => {
    if (checkoutTracked.current || cartStatus !== 'ready' || !cart || cart.lines.length === 0)
      return;
    checkoutTracked.current = true;
    track({ type: 'begin_checkout' });
  }, [cartStatus, cart]);

  // Cart empty guard
  React.useEffect(() => {
    if (cartStatus === 'ready' && (!cart || cart.lines.length === 0)) {
      router.replace('/cart');
    }
  }, [cartStatus, cart, router]);

  // Sync user email if it becomes available
  const userEmail = sessionUser?.email;
  const [prevUserEmail, setPrevUserEmail] = React.useState(userEmail);
  if (userEmail && userEmail !== prevUserEmail) {
    setPrevUserEmail(userEmail);
    if (!values.email) {
      setValues((prev) => ({ ...prev, email: userEmail }));
    }
  }

  const shippingMethodId = values.shippingMethodId;
  const cartUpdatedAt = cart?.updatedAt;

  // Fetch quote manually (retry)
  const fetchQuote = React.useCallback(async () => {
    if (!cart || cart.lines.length === 0) return;
    setQuoteStatus('loading');
    try {
      const q = await browserApi.checkout.quote(shippingMethodId);
      setQuote(q);
      setQuoteStatus('ready');
    } catch (err) {
      if (isApiError(err) && err.code === 'CART_EMPTY') {
        router.replace('/cart');
        return;
      }
      setQuoteStatus('error');
    }
  }, [cart, shippingMethodId, router]);

  React.useEffect(() => {
    if (!cart || cart.lines.length === 0) return;
    let active = true;
    browserApi.checkout
      .quote(shippingMethodId)
      .then((q) => {
        if (!active) return;
        setQuote(q);
        setQuoteStatus('ready');
      })
      .catch((err) => {
        if (!active) return;
        if (isApiError(err) && err.code === 'CART_EMPTY') {
          router.replace('/cart');
          return;
        }
        setQuoteStatus('error');
      });

    return () => {
      active = false;
    };
  }, [cart, shippingMethodId, cartUpdatedAt, router]);

  const handleFieldChange = (name: keyof CheckoutFormValues, value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const handleBlur = (name: keyof CheckoutFormValues) => {
    const err = validateField(name, values, store);
    setErrors((prev) => {
      if (!err) {
        if (!(name in prev)) return prev;
        const next = { ...prev };
        delete next[name];
        return next;
      }
      return { ...prev, [name]: err };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);

    const result = validateCheckout(values, store);
    if (!result.ok) {
      setErrors(result.errors);
      summaryRef.current?.focus();
      return;
    }

    if (!quote) return;

    setSubmitting(true);

    try {
      const body = toPlaceOrderBody(result.body, quote.total);
      const attemptKey = keys.current.current();
      const res = await browserApi.checkout.placeOrder(body, attemptKey);

      useCartStore.getState().reset();
      router.push(
        `/order-confirmation/${res.order.number}?token=${encodeURIComponent(res.confirmationToken)}`,
      );
    } catch (err) {
      setSubmitting(false);

      if (isApiError(err)) {
        if (err.code === 'VALIDATION_FAILED') {
          const detailsObj =
            err.details && typeof err.details === 'object'
              ? (err.details as Record<string, unknown>)
              : null;
          const rawFields = (err.fields ?? detailsObj?.fields) as
            Record<string, string[]> | null | undefined;
          const mapped = mapApiFieldErrors(rawFields);
          setErrors(mapped);
          summaryRef.current?.focus();
          keys.current.renew();
        } else if (err.code === 'PRICE_CHANGED') {
          const detailsObj =
            err.details && typeof err.details === 'object'
              ? (err.details as Record<string, unknown>)
              : null;
          const fieldsObj =
            err.fields && typeof err.fields === 'object'
              ? (err.fields as Record<string, unknown>)
              : null;
          const newQuote = (detailsObj?.quote ?? fieldsObj?.quote) as Quote | undefined;
          if (newQuote) {
            setQuote(newQuote);
          }
          setBanner({
            kind: 'price',
            message: 'Prices changed since you started checkout. Please review the new total.',
          });
          keys.current.renew();
          if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
            try {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            } catch {}
          }
        } else if (err.code === 'OUT_OF_STOCK') {
          const detailsObj =
            err.details && typeof err.details === 'object'
              ? (err.details as Record<string, unknown>)
              : null;
          const fieldsObj =
            err.fields && typeof err.fields === 'object'
              ? (err.fields as Record<string, unknown>)
              : null;
          const rawLines = (detailsObj?.lines ?? fieldsObj?.lines) as
            Array<{ lineId?: string }> | undefined;
          const lineNames = (rawLines ?? []).map((l: { lineId?: string }) => {
            const line = cart?.lines.find((cl) => cl.id === l.lineId);
            return line?.productName ?? 'Item';
          });
          setBanner({
            kind: 'stock',
            message: 'Some items are no longer available.',
            lines: lineNames,
          });
          await useCartStore.getState().hydrate();
          keys.current.renew();
          if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
            try {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            } catch {}
          }
        } else if (err.code === 'CART_EMPTY') {
          router.replace('/cart');
        } else if (err.code === 'SHIPPING_METHOD_UNAVAILABLE') {
          setErrors((prev) => ({
            ...prev,
            shippingMethodId: 'Choose a delivery method.',
          }));
          keys.current.renew();
        } else if (err.code === 'PAYMENT_METHOD_UNAVAILABLE') {
          setErrors((prev) => ({
            ...prev,
            paymentMethodId: 'Choose a payment method.',
          }));
          keys.current.renew();
        } else if (err.code === 'IDEMPOTENCY_CONFLICT') {
          keys.current.renew();
          setBanner({ kind: 'error', message: toUserMessage(err) });
        } else if (err.code === 'NETWORK_ERROR') {
          setBanner({
            kind: 'network',
            message: 'You seem to be offline. Your order was not placed. Try again.',
          });
          // key is NOT renewed on network error
          if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
            try {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            } catch {}
          }
        } else {
          setBanner({ kind: 'error', message: toUserMessage(err) });
          if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
            try {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            } catch {}
          }
        }
      } else {
        setBanner({ kind: 'error', message: toUserMessage(err) });
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
          try {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } catch {}
        }
      }
    }
  };

  const hasErrors = CHECKOUT_FIELDS.some((k) => Boolean(errors[k]));
  const totalStr = quote ? formatMoney(quote.total) : '';

  if (!cart) return null;

  return (
    <div className="min-h-screen bg-bg pb-20">
      {/* Top Checkout Breadcrumb Banner */}
      <div className="border-b border-border bg-surface/80 backdrop-blur-sm py-4">
        <Container>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-caption font-medium text-fg-muted">
              <Link href="/cart" className="hover:text-fg transition-colors">
                Cart
              </Link>
              <span>/</span>
              <span className="text-fg font-semibold">Checkout</span>
              <span>/</span>
              <span className="text-fg-muted/60">Confirmation</span>
            </div>

            <div className="flex items-center gap-2 text-caption text-fg-muted">
              <Lock size={14} className="text-accent" />
              <span>256-Bit SSL Secure Checkout</span>
            </div>
          </div>
        </Container>
      </div>

      {/* Mobile summary accordion */}
      <div className="lg:hidden border-b border-border bg-surface-2 p-4">
        <button
          type="button"
          aria-expanded={mobileSummaryOpen}
          onClick={() => setMobileSummaryOpen((prev) => !prev)}
          className="flex w-full items-center justify-between text-body font-medium text-fg"
        >
          <span>
            {mobileSummaryOpen
              ? `Hide order summary ${totalStr}`
              : `Show order summary ${totalStr}`}
          </span>
          <span className="text-small text-accent underline">
            {mobileSummaryOpen ? 'Hide' : 'Show'}
          </span>
        </button>

        {mobileSummaryOpen && (
          <div className="mt-4">
            <OrderSummary
              cart={cart}
              quote={quote}
              status={quoteStatus}
              taxLabel={store.taxLabel}
              onRetry={fetchQuote}
            />
          </div>
        )}
      </div>

      <Container className="py-10 lg:grid lg:grid-cols-12 lg:gap-12 items-start">
        <div className="lg:col-span-7 space-y-8">
          {/* Banner alerts */}
          {banner && (
            <div
              role="alert"
              className={
                banner.kind === 'price' || banner.kind === 'stock'
                  ? 'border border-warning bg-warning/10 text-warning rounded-xl p-4 space-y-2 shadow-xs'
                  : 'border border-danger bg-danger/10 text-danger rounded-xl p-4 space-y-2 shadow-xs'
              }
            >
              <p className="font-medium text-body">{banner.message}</p>
              {banner.lines && banner.lines.length > 0 && (
                <ul className="list-disc pl-5 text-small">
                  {banner.lines.map((name, i) => (
                    <li key={i}>{name}</li>
                  ))}
                </ul>
              )}
              {banner.kind === 'stock' && (
                <p className="text-small">
                  <Link href="/cart" className="underline font-medium">
                    Edit cart
                  </Link>
                </p>
              )}
            </div>
          )}

          {/* Error Summary */}
          {hasErrors && (
            <div
              role="alert"
              tabIndex={-1}
              ref={summaryRef}
              className="rounded-xl border border-danger/30 bg-danger/10 p-5 text-small text-danger outline-none space-y-2 shadow-xs"
            >
              <p className="font-semibold text-body-sm">Please fix these fields:</p>
              <ul className="list-disc pl-5 space-y-1">
                {CHECKOUT_FIELDS.filter((k) => errors[k]).map((k) => (
                  <li key={k}>
                    <a href={`#field-${k}`} className="underline hover:opacity-80">
                      {errors[k]}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <form noValidate onSubmit={handleSubmit}>
            <fieldset disabled={submitting} className="space-y-6">
              {/* 1. Contact Card */}
              <section
                aria-labelledby="section-contact"
                className="rounded-2xl border border-border bg-surface p-6 sm:p-7 shadow-card space-y-5"
              >
                <div className="flex items-center justify-between border-b border-border pb-4">
                  <div className="flex items-center gap-3">
                    <span className="flex size-7 items-center justify-center rounded-full bg-accent text-accent-fg text-caption font-bold">
                      1
                    </span>
                    <h2 id="section-contact" className="text-title font-semibold text-fg">
                      1. Contact
                    </h2>
                  </div>

                  {sessionStatus === 'signed-in' ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-pill bg-success/10 text-success text-caption font-medium">
                      <CheckCircle2 size={13} />
                      Signed in
                    </span>
                  ) : (
                    <Link
                      href="/account/sign-in?next=/checkout"
                      className="text-caption font-medium text-accent hover:underline"
                    >
                      Already have an account? Sign in
                    </Link>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field id="field-email" label="Email" error={errors.email}>
                    {(aria) => (
                      <Input
                        {...aria}
                        type="email"
                        autoComplete="email"
                        placeholder="your.email@example.com"
                        value={values.email}
                        onChange={(e) => handleFieldChange('email', e.target.value)}
                        onBlur={() => handleBlur('email')}
                      />
                    )}
                  </Field>

                  <Field id="field-phone" label="Phone" error={errors.phone}>
                    {(aria) => (
                      <Input
                        {...aria}
                        type="tel"
                        autoComplete="tel"
                        placeholder="+880 1700 000000"
                        value={values.phone}
                        onChange={(e) => handleFieldChange('phone', e.target.value)}
                        onBlur={() => handleBlur('phone')}
                      />
                    )}
                  </Field>
                </div>
              </section>

              {/* 2. Delivery address Card */}
              <section
                aria-labelledby="section-delivery"
                className="rounded-2xl border border-border bg-surface p-6 sm:p-7 shadow-card space-y-5"
              >
                <div className="flex items-center gap-3 border-b border-border pb-4">
                  <span className="flex size-7 items-center justify-center rounded-full bg-accent text-accent-fg text-caption font-bold">
                    2
                  </span>
                  <h2 id="section-delivery" className="text-title font-semibold text-fg">
                    2. Delivery address
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field id="field-firstName" label="First name" error={errors.firstName}>
                    {(aria) => (
                      <Input
                        {...aria}
                        type="text"
                        autoComplete="given-name"
                        placeholder="First name"
                        value={values.firstName}
                        onChange={(e) => handleFieldChange('firstName', e.target.value)}
                        onBlur={() => handleBlur('firstName')}
                      />
                    )}
                  </Field>

                  <Field id="field-lastName" label="Last name" error={errors.lastName}>
                    {(aria) => (
                      <Input
                        {...aria}
                        type="text"
                        autoComplete="family-name"
                        placeholder="Last name"
                        value={values.lastName}
                        onChange={(e) => handleFieldChange('lastName', e.target.value)}
                        onBlur={() => handleBlur('lastName')}
                      />
                    )}
                  </Field>
                </div>

                <Field id="field-line1" label="Address" error={errors.line1}>
                  {(aria) => (
                    <Input
                      {...aria}
                      type="text"
                      autoComplete="address-line1"
                      placeholder="House, road, street address"
                      value={values.line1}
                      onChange={(e) => handleFieldChange('line1', e.target.value)}
                      onBlur={() => handleBlur('line1')}
                    />
                  )}
                </Field>

                <Field
                  id="field-line2"
                  label="Apartment, suite, unit (optional)"
                  optional
                  error={errors.line2}
                >
                  {(aria) => (
                    <Input
                      {...aria}
                      type="text"
                      autoComplete="address-line2"
                      placeholder="Apt 4B, 3rd floor (optional)"
                      value={values.line2}
                      onChange={(e) => handleFieldChange('line2', e.target.value)}
                      onBlur={() => handleBlur('line2')}
                    />
                  )}
                </Field>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field id="field-city" label="City" error={errors.city}>
                    {(aria) => (
                      <Input
                        {...aria}
                        type="text"
                        autoComplete="address-level2"
                        placeholder="e.g. Dhaka"
                        value={values.city}
                        onChange={(e) => handleFieldChange('city', e.target.value)}
                        onBlur={() => handleBlur('city')}
                      />
                    )}
                  </Field>

                  <Field id="field-postalCode" label="Postal code" error={errors.postalCode}>
                    {(aria) => (
                      <Input
                        {...aria}
                        type="text"
                        autoComplete="postal-code"
                        placeholder="e.g. 1205"
                        value={values.postalCode}
                        onChange={(e) => handleFieldChange('postalCode', e.target.value)}
                        onBlur={() => handleBlur('postalCode')}
                      />
                    )}
                  </Field>
                </div>

                <Field id="field-countryCode" label="Country" error={errors.countryCode}>
                  {(aria) => (
                    <Select
                      {...aria}
                      autoComplete="country"
                      value={values.countryCode}
                      onChange={(e) => handleFieldChange('countryCode', e.target.value)}
                      onBlur={() => handleBlur('countryCode')}
                    >
                      {store.countries.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </section>

              {/* 3. Delivery method Card */}
              <section
                aria-labelledby="section-method"
                className="rounded-2xl border border-border bg-surface p-6 sm:p-7 shadow-card space-y-5"
              >
                <div className="flex items-center gap-3 border-b border-border pb-4">
                  <span className="flex size-7 items-center justify-center rounded-full bg-accent text-accent-fg text-caption font-bold">
                    3
                  </span>
                  <h2 id="section-method" className="text-title font-semibold text-fg">
                    3. Delivery method
                  </h2>
                </div>

                <ShippingMethodPicker
                  methods={store.shippingMethods}
                  selectedId={values.shippingMethodId}
                  quote={quote}
                  onChange={(id) => handleFieldChange('shippingMethodId', id)}
                  error={errors.shippingMethodId}
                />
              </section>

              {/* 4. Payment Card */}
              <section
                aria-labelledby="section-payment"
                className="rounded-2xl border border-border bg-surface p-6 sm:p-7 shadow-card space-y-5"
              >
                <div className="flex items-center justify-between border-b border-border pb-4">
                  <div className="flex items-center gap-3">
                    <span className="flex size-7 items-center justify-center rounded-full bg-accent text-accent-fg text-caption font-bold">
                      4
                    </span>
                    <h2 id="section-payment" className="text-title font-semibold text-fg">
                      4. Payment
                    </h2>
                  </div>

                  <span className="text-caption text-fg-muted flex items-center gap-1.5">
                    <Lock size={13} className="text-accent" />
                    Encrypted
                  </span>
                </div>

                {/* COD highlight badge */}
                <div className="rounded-xl border border-accent/20 bg-accent/5 p-4 flex items-start gap-3">
                  <Banknote size={20} className="text-accent shrink-0 mt-0.5" />
                  <div className="text-caption leading-relaxed">
                    <span className="font-semibold text-fg block text-body-sm">
                      Cash on Delivery Available (ক্যাশ অন ডেলিভারি)
                    </span>
                    <span className="text-fg-muted">
                      No advance payment needed. Inspect and verify your parcel when it arrives,
                      then pay in cash.
                    </span>
                  </div>
                </div>

                <PaymentMethodPicker
                  methods={store.paymentMethods}
                  selectedId={values.paymentMethodId}
                  onChange={(id) => handleFieldChange('paymentMethodId', id)}
                  error={errors.paymentMethodId}
                />
              </section>

              {/* Order note Card */}
              <section className="rounded-2xl border border-border bg-surface p-6 sm:p-7 shadow-card space-y-4">
                <Field id="field-note" label="Order note (optional)" optional error={errors.note}>
                  {(aria) => (
                    <div>
                      <textarea
                        {...aria}
                        rows={3}
                        placeholder="Special delivery instructions (e.g. Call before delivery, landmark)"
                        value={values.note}
                        onChange={(e) => handleFieldChange('note', e.target.value)}
                        onBlur={() => handleBlur('note')}
                        className="w-full rounded-xl border border-border bg-surface p-3 text-body text-fg placeholder:text-fg-muted focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                      />
                      <p className="text-caption text-fg-muted text-right mt-1">
                        {values.note.length}/500
                      </p>
                    </div>
                  )}
                </Field>
              </section>

              {/* Submit Button & Guarantees */}
              <div className="pt-2 space-y-4">
                <Button
                  type="submit"
                  size="lg"
                  loading={submitting}
                  disabled={quoteStatus === 'loading'}
                  className="w-full h-13 text-body-lg font-semibold shadow-card"
                >
                  {submitting
                    ? 'Placing your order…'
                    : quote
                      ? `Place order — ${formatMoney(quote.total)}`
                      : 'Place order'}
                </Button>

                {quoteStatus === 'loading' && (
                  <p className="text-center text-caption text-fg-muted">Calculating total…</p>
                )}

                {/* Trust and Buyer Protection Badges */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-caption text-fg-muted">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={16} className="text-accent shrink-0" />
                    <span>7-Day Easy Returns</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Truck size={16} className="text-accent shrink-0" />
                    <span>Courier Tracking</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Banknote size={16} className="text-accent shrink-0" />
                    <span>Pay Cash on Delivery</span>
                  </div>
                </div>
              </div>
            </fieldset>
          </form>
        </div>

        {/* Desktop summary */}
        <div className="hidden lg:block lg:col-span-5 lg:sticky lg:top-24 self-start">
          <OrderSummary
            cart={cart}
            quote={quote}
            status={quoteStatus}
            taxLabel={store.taxLabel}
            onRetry={fetchQuote}
          />
        </div>
      </Container>
    </div>
  );
}
