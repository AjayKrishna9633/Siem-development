import React, { useCallback, useState } from 'react';
import { BellRing, KeyRound } from 'lucide-react';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Panel, PanelHeader } from '@/components/ui/Panel.tsx';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { SettingsTabs } from '@/components/common/SettingsTabs.tsx';
import { useRemote } from '@/hooks/useRemote.ts';
import { DELIVERY_LOAD_ERROR } from '../constants/delivery.ts';
import { alertSettingsService } from '../api/alertSettingsApi.ts';
import { AlertSettingsForm } from '../components/AlertSettingsForm.tsx';
import { DeliveryStatusPanel } from '../components/DeliveryStatusPanel.tsx';
import { TestNotificationPanel } from '../components/TestNotificationPanel.tsx';
import type { IAlertSettings } from '../types/alertSettings.types.ts';

export const AlertSettingsPage: React.FC = () => {
  const fetchSettings = useCallback(() => alertSettingsService.get(), []);
  const { data, loading, error } = useRemote(fetchSettings, 'Failed to load the alert settings.');
  const fetchDelivery = useCallback(() => alertSettingsService.delivery(), []);
  const delivery = useRemote(fetchDelivery, DELIVERY_LOAD_ERROR);
  const [saved, setSaved] = useState<IAlertSettings | null>(null);
  const settings = saved ?? data;

  // Replaces the form with the latest saved settings, e.g. after someone else saved.
  const reload = () => {
    alertSettingsService
      .get()
      .then(setSaved)
      .catch(() => {});
  };

  return (
    <Page className="max-w-4xl">
      <PageHeader
        title="Alerts"
        description="Which events become alerts, how repeats are grouped, and who is notified."
        crumbs={[{ label: 'Settings' }, { label: 'Alerts' }]}
        icon={<BellRing className="size-5" />}
      />
      <SettingsTabs />

      {error && (
        <p
          role="alert"
          className="rounded border border-high/40 bg-high/10 px-3 py-2 text-sm text-high"
        >
          {error}
        </p>
      )}
      {loading && !settings && <p className="font-mono text-xs text-muted">LOADING...</p>}

      {settings && (
        <>
          {!settings.encryptionAvailable && (
            <p className="flex items-start gap-2 rounded border border-high/40 bg-high/10 px-3 py-2 text-sm text-high">
              <KeyRound className="mt-0.5 size-4 shrink-0" />
              SETTINGS_ENCRYPTION_KEY isn&apos;t set on the server, so a Telegram bot token
              can&apos;t be stored. Everything else can still be saved.
            </p>
          )}
          <Panel>
            <PanelHeader
              title="Alert rules and notifications"
              subtitle={
                settings.version > 0 ? (
                  <>
                    Last saved <LocalTime value={settings.updatedAt} />
                  </>
                ) : (
                  'Defaults: never saved'
                )
              }
            />
            <div className="p-5">
              <AlertSettingsForm
                key={settings.version}
                settings={settings}
                onSaved={setSaved}
                onReload={reload}
              />
            </div>
          </Panel>
          <Panel>
            <PanelHeader title="Delivery" />
            <div className="p-5">
              <DeliveryStatusPanel
                status={delivery.data}
                loading={delivery.loading}
                error={delivery.error}
                onRefresh={delivery.reload}
              />
            </div>
          </Panel>
          <Panel>
            <PanelHeader title="Test" />
            <div className="p-5">
              <TestNotificationPanel />
            </div>
          </Panel>
        </>
      )}
    </Page>
  );
};
