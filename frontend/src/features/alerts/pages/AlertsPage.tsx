import React, { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Panel } from '@/components/ui/Panel.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { CursorPager } from '@/components/common/CursorPager.tsx';
import { useRemote } from '@/hooks/useRemote.ts';
import { agentsService } from '@/features/agents';
import { DeliveryHealthBanner } from '@/features/alert-settings';
import { can, useAuthStore } from '@/features/auth';
import { isAlertId } from '../api/alertsApi.ts';
import { AlertKpis } from '../components/AlertKpis.tsx';
import { AlertFilters, type IAgentOption } from '../components/AlertFilters.tsx';
import { AlertsTable } from '../components/AlertsTable.tsx';
import { AlertDetailDrawer } from '../components/AlertDetailDrawer.tsx';
import { useAlert, useAlertList, useAlertSummary } from '../hooks/useAlerts.ts';
import { filtersFromParams, filtersToParams, hasActiveFilters, toQuery } from '../utils/filters.ts';
import type { IAlert, IAlertFilters } from '../types/alert.types.ts';

const OPEN_ALERT_PARAM = 'alert';

export const AlertsPage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => filtersFromParams(searchParams), [searchParams]);
  const rawAlertId = searchParams.get(OPEN_ALERT_PARAM);
  const alertId = rawAlertId && isAlertId(rawAlertId) ? rawAlertId : null;

  const filtersKey = filtersToParams(filters).toString();
  const list = useAlertList(filtersKey, () => toQuery(filters, new Date()));
  const kpis = useAlertSummary();
  const opened = useAlert(alertId);

  const fetchAgents = useCallback(() => agentsService.list(), []);
  const { data: agentList } = useRemote(fetchAgents, 'Failed to load agents.');

  // Agents from Wazuh, plus any seen in alerts (removed agents keep their alerts).
  const agents = useMemo<IAgentOption[]>(() => {
    const byId = new Map<string, string>();
    agentList?.forEach((a) => byId.set(a.wazuhId, a.name));
    list.alerts.forEach((a) => {
      if (a.agent.id && !byId.has(a.agent.id)) byId.set(a.agent.id, a.agent.name ?? a.agent.id);
    });
    if (filters.agentId && !byId.has(filters.agentId)) {
      byId.set(filters.agentId, `Agent ${filters.agentId}`);
    }
    return [...byId]
      .map(([id, name]) => ({ id, label: `${name} (${id})` }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [agentList, list.alerts, filters.agentId]);

  const setFilters = (next: IAlertFilters, open: string | null = null) => {
    const params = filtersToParams(next);
    if (open) params.set(OPEN_ALERT_PARAM, open);
    setSearchParams(params, { replace: true });
  };

  const refreshAll = () => {
    list.reload();
    kpis.reload();
    opened.reload();
  };

  const openAlert = (alert: IAlert) => setFilters(filters, alert.id);
  const active = hasActiveFilters(filters);

  return (
    <Page>
      <PageHeader
        crumbs={[{ label: 'Alerts' }]}
        title="Alerts"
        description="Raised by Wazuh events at or above the alert threshold, and by SIEMple's detection rules. Triage, assign and close them here."
      />

      {can(user, 'settings.manage') && <DeliveryHealthBanner />}

      <AlertKpis summary={kpis.summary} loading={kpis.loading} />

      <Panel className="bg-raised/30">
        <AlertFilters
          filters={filters}
          onChange={(patch) => setFilters({ ...filters, ...patch })}
          onClear={() => setSearchParams(new URLSearchParams(), { replace: true })}
          onRefresh={refreshAll}
          agents={agents}
          loading={list.firstLoad || list.refreshing}
          hasActiveFilters={active}
        />

        {list.error ? (
          <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <p className="text-sm text-high">{list.error}</p>
            <Button size="sm" variant="outline" onClick={list.reload}>
              Try again
            </Button>
          </div>
        ) : (
          <AlertsTable
            alerts={list.alerts}
            loading={list.firstLoad}
            refreshing={list.refreshing}
            selectedId={alertId}
            emptyText={
              active
                ? 'No alerts match these filters.'
                : 'No open alerts. New ones appear here within seconds of a matching event.'
            }
            onSelect={openAlert}
          />
        )}

        <CursorPager
          label="Alert pages"
          noun={{ one: 'alert', many: 'alerts' }}
          pageNumber={list.pageNumber}
          count={list.error ? 0 : list.alerts.length}
          hasNewer={list.hasNewer}
          hasOlder={list.hasOlder && !list.error}
          busy={list.firstLoad || list.refreshing}
          onNewer={list.newer}
          onOlder={list.older}
        />
      </Panel>

      {alertId && (
        <AlertDetailDrawer
          detail={opened.detail}
          loading={opened.loading}
          error={opened.error}
          onClose={() => setFilters(filters)}
          onChanged={refreshAll}
        />
      )}
    </Page>
  );
};
