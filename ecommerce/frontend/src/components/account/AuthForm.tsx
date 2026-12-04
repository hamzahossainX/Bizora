'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Sparkles, Zap, Package, ShieldCheck, Lock, ArrowRight } from 'lucide-react';
import { useSessionStore } from '@/stores/session-store';
import { isApiError, toUserMessage } from '@/lib/api/errors';
import { safeNextPath } from '@/lib/auth/redirect';
import { validateSignIn, validateRegister, type RegisterValues } from '@/lib/auth/validation';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';

export interface AuthFormProps {
  mode: 'sign-in' | 'register';
}

export default function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = searchParams.get('next');

  const sessionStatus = useSessionStore((s) => s.status);
  const submittedRef = React.useRef(false);

  const [values, setValues] = React.useState<RegisterValues>({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
  });

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formAlert, setFormAlert] = React.useState<string | null>(null);
  const [emailTaken, setEmailTaken] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  // If already signed in when arriving, redirect to /account
  React.useEffect(() => {
    if (sessionStatus === 'signed-in' && !submittedRef.current) {
      router.replace('/account');
    }
  }, [sessionStatus, router]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setValues((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
    if (name === 'email' && emailTaken) {
      setEmailTaken(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormAlert(null);
    setEmailTaken(false);

    if (mode === 'sign-in') {
      const res = validateSignIn({
        email: values.email,
        password: values.password,
      });

      if (!res.ok) {
        setErrors(res.errors);
        const firstKey = Object.keys(res.errors)[0];
        const el = document.getElementById(`sign-in-${firstKey}`);
        el?.focus();
        return;
      }

      setErrors({});
      setSubmitting(true);
      submittedRef.current = true;

      try {
        await useSessionStore.getState().signIn(res.data);
        const destination = safeNextPath(nextParam);
        router.replace(destination);
      } catch (err) {
        setSubmitting(false);
        submittedRef.current = false;
        if (isApiError(err)) {
          if (err.code === 'INVALID_CREDENTIALS') {
            setFormAlert("That email and password don't match.");
          } else if (err.code === 'RATE_LIMITED') {
            setFormAlert(toUserMessage(err));
          } else if (err.code === 'VALIDATION_FAILED') {
            const fieldErrs: Record<string, string> = {};
            if (err.details && typeof err.details === 'object') {
              for (const [k, v] of Object.entries(err.details)) {
                if (Array.isArray(v) && v[0]) fieldErrs[k] = v[0];
                else if (typeof v === 'string') fieldErrs[k] = v;
              }
            }
            setErrors(fieldErrs);
          } else {
            setFormAlert(toUserMessage(err));
          }
        } else {
          setFormAlert(toUserMessage(err));
        }
      }
    } else {
      // register mode
      const res = validateRegister(values);

      if (!res.ok) {
        setErrors(res.errors);
        const firstKey = Object.keys(res.errors)[0];
        const el = document.getElementById(`register-${firstKey}`);
        el?.focus();
        return;
      }

      setErrors({});
      setSubmitting(true);
      submittedRef.current = true;

      try {
        await useSessionStore.getState().register(res.data);
        const destination = safeNextPath(nextParam);
        router.replace(destination);
      } catch (err) {
        setSubmitting(false);
        submittedRef.current = false;
        if (isApiError(err)) {
          if (err.code === 'EMAIL_TAKEN') {
            setErrors((prev) => ({
              ...prev,
              email: 'An account with this email already exists.',
            }));
            setEmailTaken(true);
          } else if (err.code === 'RATE_LIMITED') {
            setFormAlert(toUserMessage(err));
          } else if (err.code === 'VALIDATION_FAILED') {
            const fieldErrs: Record<string, string> = {};
            if (err.details && typeof err.details === 'object') {
              for (const [k, v] of Object.entries(err.details)) {
                if (Array.isArray(v) && v[0]) fieldErrs[k] = v[0];
                else if (typeof v === 'string') fieldErrs[k] = v;
              }
            }
            setErrors(fieldErrs);
          } else {
            setFormAlert(toUserMessage(err));
          }
        } else {
          setFormAlert(toUserMessage(err));
        }
      }
    }
  };

  const nextQuery = nextParam ? `?next=${encodeURIComponent(nextParam)}` : '';

  if (mode === 'register') {
    return (
      <div className="py-12 lg:py-20 px-4 sm:px-6">
        <div className="mx-auto max-w-5xl">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            {/* Left Column: Brand Story & Member Benefits */}
            <div className="lg:col-span-5 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-pill bg-surface-2 border border-border text-caption font-medium text-fg">
                <Sparkles size={14} className="text-accent" />
                <span>Join the Karughor Community</span>
              </div>

              <div className="space-y-3">
                <h1 className="font-display text-display-lg text-fg tracking-tight">
                  Create your account
                </h1>
                <p className="text-body text-fg-muted leading-relaxed">
                  Join our community of mindful shoppers. Experience seamless checkout, real-time
                  order tracking, and curated artisanal collections.
                </p>
              </div>

              {/* Member Perks */}
              <div className="space-y-4 pt-2">
                <div className="flex items-start gap-3.5">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 border border-border text-fg">
                    <Zap size={18} className="text-accent" />
                  </div>
                  <div>
                    <h2 className="text-body-sm font-semibold text-fg">Faster, 1-Click Checkout</h2>
                    <p className="text-caption text-fg-muted">
                      Save multiple addresses and default payment methods securely.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 border border-border text-fg">
                    <Package size={18} className="text-accent" />
                  </div>
                  <div>
                    <h2 className="text-body-sm font-semibold text-fg">Live Order Tracking</h2>
                    <p className="text-caption text-fg-muted">
                      Track your order live from artisan workshop to your doorstep.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 border border-border text-fg">
                    <ShieldCheck size={18} className="text-accent" />
                  </div>
                  <div>
                    <h2 className="text-body-sm font-semibold text-fg">7-Day Easy Returns</h2>
                    <p className="text-caption text-fg-muted">
                      Enjoy peace of mind with our dedicated customer care team.
                    </p>
                  </div>
                </div>
              </div>

              {/* Trust Callout */}
              <div className="flex items-center gap-2.5 pt-4 text-caption text-fg-muted border-t border-border">
                <Lock size={15} className="text-accent shrink-0" />
                <span>256-bit bank-grade encryption · Your data is never sold</span>
              </div>
            </div>

            {/* Right Column: Registration Card */}
            <div className="lg:col-span-7">
              <div className="rounded-2xl border border-border bg-surface p-7 sm:p-9 shadow-card">
                <div className="mb-6 space-y-1">
                  <h2 className="font-display text-title font-semibold text-fg">
                    Get started in 30 seconds
                  </h2>
                  <p className="text-body-sm text-fg-muted">Track orders and check out faster.</p>
                </div>

                <form noValidate onSubmit={handleSubmit} className="space-y-5">
                  {formAlert && (
                    <p
                      role="alert"
                      className="rounded-md border border-danger/30 bg-danger/10 p-4 text-small text-danger font-medium"
                    >
                      {formAlert}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field id="register-firstName" label="First name" error={errors.firstName}>
                      {(aria) => (
                        <Input
                          {...aria}
                          name="firstName"
                          type="text"
                          autoComplete="given-name"
                          placeholder="e.g. Nadia"
                          value={values.firstName}
                          onChange={handleChange}
                        />
                      )}
                    </Field>

                    <Field id="register-lastName" label="Last name" error={errors.lastName}>
                      {(aria) => (
                        <Input
                          {...aria}
                          name="lastName"
                          type="text"
                          autoComplete="family-name"
                          placeholder="e.g. Rahman"
                          value={values.lastName}
                          onChange={handleChange}
                        />
                      )}
                    </Field>
                  </div>

                  <Field id="register-email" label="Email" error={errors.email}>
                    {(aria) => (
                      <div>
                        <Input
                          {...aria}
                          name="email"
                          type="email"
                          autoComplete="email"
                          placeholder="name@example.com"
                          value={values.email}
                          onChange={handleChange}
                        />
                        {emailTaken && (
                          <p className="mt-2 text-small">
                            <Link
                              href={`/account/sign-in${nextQuery}`}
                              className="text-accent underline font-medium hover:text-accent/80"
                            >
                              Sign in instead
                            </Link>
                          </p>
                        )}
                      </div>
                    )}
                  </Field>

                  <Field
                    id="register-password"
                    label="Password"
                    hint="At least 8 characters."
                    error={errors.password}
                  >
                    {(aria) => (
                      <div className="relative flex items-center">
                        <Input
                          {...aria}
                          name="password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          placeholder="••••••••"
                          value={values.password}
                          onChange={handleChange}
                          className="pr-12"
                        />
                        <IconButton
                          type="button"
                          variant="ghost"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          aria-pressed={showPassword}
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-1 text-fg-muted hover:text-fg"
                        >
                          {showPassword ? (
                            <EyeOff size={18} aria-hidden="true" />
                          ) : (
                            <Eye size={18} aria-hidden="true" />
                          )}
                        </IconButton>
                      </div>
                    )}
                  </Field>

                  <div className="pt-2">
                    <Button type="submit" size="lg" loading={submitting} className="w-full">
                      Create account
                    </Button>
                  </div>

                  <p className="text-caption text-fg-muted text-center leading-normal">
                    By creating an account, you agree to Karughor&apos;s{' '}
                    <Link href="/about" className="underline hover:text-fg">
                      Terms
                    </Link>{' '}
                    and{' '}
                    <Link href="/about" className="underline hover:text-fg">
                      Privacy Policy
                    </Link>
                    .
                  </p>
                </form>

                <div className="mt-6 pt-6 border-t border-border text-center text-body-sm text-fg-muted">
                  <p>
                    Already have an account?{' '}
                    <Link
                      href={`/account/sign-in${nextQuery}`}
                      className="text-accent font-semibold hover:underline inline-flex items-center gap-1"
                    >
                      <span>Sign in</span>
                      <ArrowRight size={14} />
                    </Link>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // mode === 'sign-in'
  return (
    <div className="py-12 lg:py-20 px-4">
      <div className="mx-auto max-w-md">
        <div className="rounded-2xl border border-border bg-surface p-7 sm:p-9 shadow-card">
          <div className="mb-8 text-center space-y-2">
            <h1 className="font-display text-display-lg text-fg tracking-tight">Sign in</h1>
            <p className="text-body text-fg-muted">Welcome back.</p>
          </div>

          <form noValidate onSubmit={handleSubmit} className="space-y-5">
            {formAlert && (
              <p
                role="alert"
                className="rounded-md border border-danger/30 bg-danger/10 p-4 text-small text-danger font-medium"
              >
                {formAlert}
              </p>
            )}

            <Field id="sign-in-email" label="Email" error={errors.email}>
              {(aria) => (
                <Input
                  {...aria}
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={values.email}
                  onChange={handleChange}
                />
              )}
            </Field>

            <Field id="sign-in-password" label="Password" error={errors.password}>
              {(aria) => (
                <div className="relative flex items-center">
                  <Input
                    {...aria}
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    value={values.password}
                    onChange={handleChange}
                    className="pr-12"
                  />
                  <IconButton
                    type="button"
                    variant="ghost"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-1 text-fg-muted hover:text-fg"
                  >
                    {showPassword ? (
                      <EyeOff size={18} aria-hidden="true" />
                    ) : (
                      <Eye size={18} aria-hidden="true" />
                    )}
                  </IconButton>
                </div>
              )}
            </Field>

            <div className="pt-2">
              <Button type="submit" size="lg" loading={submitting} className="w-full">
                Sign in
              </Button>
            </div>
          </form>

          <div className="mt-8 pt-6 border-t border-border text-center text-body-sm text-fg-muted">
            <p>
              New here?{' '}
              <Link
                href={`/account/register${nextQuery}`}
                className="text-accent font-semibold hover:underline inline-flex items-center gap-1"
              >
                <span>Create an account</span>
                <ArrowRight size={14} />
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
