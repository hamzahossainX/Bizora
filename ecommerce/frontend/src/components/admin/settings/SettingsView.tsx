'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/admin/ui/PageHeader';
import { Tabs, TabsContent } from '@/components/admin/ui/Tabs';
import { Banner } from '@/components/admin/ui/Banner';
import { Spinner } from '@/components/ui/Spinner';
import { StoreTab } from './StoreTab';
import { DeliveryTab } from './DeliveryTab';
import { PaymentsTab } from './PaymentsTab';
import { ConfirmHost } from '@/components/admin/ui/ConfirmDialog';
import { useStaffStore } from '@/stores/admin/staff-store';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import type { AdminSettings } from '@/lib/admin/types';

export function SettingsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentTab = searchParams.get('tab') || 'store';

  const staff = useStaffStore((s) => s.staff);
  const isViewer = staff?.role === 'viewer';

  const [settings, setSettings] = React.useState<AdminSettings | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    adminApi.settings
      .get()
      .then((res) => {
        if (!active) return;
        setSettings(res);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(toAdminMessage(err));
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleTabChange = (val: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', val);
    router.replace(`/admin/settings?${params.toString()}`);
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner className="size-8" />
      </div>
    );
  }

  if (loadError || !settings) {
    return (
      <div className="p-6">
        <Banner tone="danger">{loadError || 'Failed to load settings'}</Banner>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-24">
      <ConfirmHost />

      <PageHeader
        title="Settings"
        description="Manage store preferences, shipping, and payment options."
      />

      {isViewer && (
        <Banner tone="info">
          Staff with viewer role cannot edit settings. Controls are read-only.
        </Banner>
      )}

      <Tabs
        value={currentTab}
        onValueChange={handleTabChange}
        tabs={[
          { value: 'store', label: 'Store' },
          { value: 'delivery', label: 'Delivery' },
          { value: 'payments', label: 'Payments' },
        ]}
      >
        <div className="pt-6">
          <TabsContent value="store">
            <StoreTab settings={settings} onUpdate={setSettings} disabled={isViewer} />
          </TabsContent>

          <TabsContent value="delivery">
            <DeliveryTab settings={settings} onUpdate={setSettings} disabled={isViewer} />
          </TabsContent>

          <TabsContent value="payments">
            <PaymentsTab settings={settings} onUpdate={setSettings} disabled={isViewer} />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
