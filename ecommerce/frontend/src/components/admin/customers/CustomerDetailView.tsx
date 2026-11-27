'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PageHeader } from '@/components/admin/ui/PageHeader';
import { SectionCard } from '@/components/admin/ui/SectionCard';
import { KeyValueList, type KeyValueItem } from '@/components/admin/ui/KeyValueList';
import { DataTable } from '@/components/admin/ui/DataTable';
import { MetadataPanel } from '@/components/admin/ui/MetadataPanel';
import { StatusPill } from '@/components/admin/ui/StatusPill';
import { EmptyState } from '@/components/admin/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { orderColumns } from '@/components/admin/orders/order-columns';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { formatDate } from '@/lib/format/date';
import { formatMoney } from '@/lib/format/money';
import type { AdminCustomer } from '@/lib/admin/types';

export interface CustomerDetailViewProps {
  id: string;
}

export function CustomerDetailView({ id }: CustomerDetailViewProps) {
  const [customer, setCustomer] = React.useState<AdminCustomer | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [notFound, setNotFound] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;

    adminApi.customers
      .get(id)
      .then((res) => {
        if (!active) return;
        setCustomer(res);
        setNotFound(false);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 404 || err?.code === 'NOT_FOUND') {
          setNotFound(true);
        } else {
          setError(toAdminMessage(err));
        }
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Customer" description="Loading customer details..." />
        <div className="p-8 text-center text-fg-muted bg-surface rounded-lg border border-border">
          Loading customer...
        </div>
      </div>
    );
  }

  if (notFound || !customer) {
    return (
      <div className="space-y-6">
        <PageHeader title="Customer" description="Customer details" />
        {error ? (
          <div className="space-y-4">
            <p className="text-body text-danger">{error}</p>
            <Button asChild variant="secondary">
              <Link href="/admin/customers">Back to customers</Link>
            </Button>
          </div>
        ) : (
          <EmptyState
            title="Customer not found."
            description="The requested customer does not exist or has been removed."
            action={
              <Button asChild variant="secondary">
                <Link href="/admin/customers">Back to customers</Link>
              </Button>
            }
          />
        )}
      </div>
    );
  }

  const customerItems: KeyValueItem[] = [
    {
      label: 'Email',
      value: (
        <a href={`mailto:${customer.email}`} className="text-accent hover:underline">
          {customer.email}
        </a>
      ),
    },
    { label: 'Joined', value: formatDate(customer.createdAt) },
    {
      label: 'Newsletter',
      value: customer.newsletterSubscribed ? 'Subscribed' : 'Not subscribed',
    },
    { label: 'Orders', value: String(customer.orderCount) },
    { label: 'Total spent', value: formatMoney(customer.totalSpent), mono: true },
  ];

  const metadataItems = [
    { label: 'Customer ID', value: customer.id, copyable: true },
    { label: 'Email', value: customer.email, copyable: true },
    { label: 'Joined', value: formatDate(customer.createdAt) },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="gap-1.5 -ml-2 text-fg-muted hover:text-fg"
        >
          <Link href="/admin/customers">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Customers</span>
          </Link>
        </Button>
      </div>

      <PageHeader
        title={`${customer.firstName} ${customer.lastName}`}
        description={`Customer since ${formatDate(customer.createdAt)}`}
        actions={<StatusPill kind="account" value={customer.isActive} />}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left 2 cols: Info + Orders list */}
        <div className="space-y-6 lg:col-span-2">
          {/* Customer Overview */}
          <SectionCard title="Overview">
            <div className="space-y-4">
              <KeyValueList items={customerItems} />
              <p className="text-caption text-fg-muted pt-2 border-t border-border">
                Customer details are read-only in this version.
              </p>
            </div>
          </SectionCard>

          {/* Orders */}
          <SectionCard title="Orders">
            {customer.orders.length === 0 ? (
              <EmptyState
                title="No orders yet."
                description="This customer has not placed any orders yet."
              />
            ) : (
              <DataTable
                columns={orderColumns}
                rows={customer.orders}
                rowKey={(r) => r.number}
                caption="Customer orders"
              />
            )}
          </SectionCard>
        </div>

        {/* Right col: Metadata */}
        <div className="space-y-6">
          <MetadataPanel items={metadataItems} raw={customer} />
        </div>
      </div>
    </div>
  );
}
