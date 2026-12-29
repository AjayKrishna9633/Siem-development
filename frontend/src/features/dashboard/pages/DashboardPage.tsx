import React from 'react';
import { Link, useNavigate } from 'react-router';
import { LayoutDashboard, Plus, RefreshCw, Server } from 'lucide-react';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { StatTiles, type IStat } from '@/components/common/StatTiles.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { EmptyState } from '@/components/ui/Misc.tsx';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Panel } from '@/components/ui/Panel.tsx';
import { can, useAuthStore } from '@/features/auth';
import { AgentOverviewTable } from '../components/AgentOverviewTable.tsx';
import { useAgentOverview } from '../hooks/useAgentOverview.ts';
import type { IAgentOverview } from '../types/dashboard.types.ts';
import { alertsPath } from '../utils/links.ts';

const notActive = ({ disconnected, pending, neverConnected }: IAgentOverview['status']): string =>
  [
    disconnected && `${disconnected} disconnected`,
    pending && `${pending} pending`,
    neverConnected && `${neverConnected} never connected`,
  ]
    .filter(Boolean)
    .join(', ');

const tiles = (overview: IAgentOverview | null): IStat[] => {
  const { status, openAlerts } = overview ?? {
    status: { active: 0, disconnected: 0, pending: 0, neverConnected: 0 },
    openAlerts: { critical: 0, high: 0, medium: 0, low: 0 },
  };
  const agents = status.active + status.disconnected + status.pending + status.neverConnected;
  return [
    {
      label: 'Agents active',
      value: `${status.active} of ${agents}`,
      to: '/agents',
      note: notActive(status),
    },
    {
      label: 'Open critical',
      value: openAlerts.critical.toLocaleString(),
      to: alertsPath('critical'),
    },
    { label: 'Open high', value: openAlerts.high.toLocaleString(), to: alertsPath('high') },
    // No link: the Alerts page filters by one severity at a time.
    {
      label: 'Open medium and low',
      value: (openAlerts.medium + openAlerts.low).toLocaleString(),
    },
  ];
};

const otherAlertsText = (count: number): string =>
  count === 1
    ? '1 more open alert is not on a listed agent: it belongs to the Wazuh manager, to a removed agent, or to a detection rule that groups by address or user.'
    : `${count.toLocaleString()} more open alerts are not on a listed agent: they belong to the Wazuh manager, to a removed agent, or to a detection rule that groups by address or user.`;

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const canManage = can(
    useAuthStore((s) => s.user),
    'agents.manage',
  );
  const { data, loading, error, reload } = useAgentOverview();

  const content = () => {
    if (!data && error)
      return (
        <Panel>
          <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <p className="text-sm text-high">{error}</p>
            <Button size="sm" variant="outline" onClick={reload} disabled={loading}>
              Try again
            </Button>
            {/* Alerts come from the database, so that page works without Wazuh. */}
            <Link to="/alerts" className="text-sm text-accent hover:underline">
              Go to Alerts
            </Link>
          </div>
        </Panel>
      );
    if (data?.agents.length === 0)
      return (
        <EmptyState
          icon={<Server className="size-6" />}
          title="No agents yet"
          description={
            canManage
              ? 'Add an agent to start collecting security events from a machine.'
              : 'An administrator can add agents.'
          }
          action={
            canManage && (
              <Button
                variant="primary"
                icon={<Plus className="size-4" />}
                onClick={() => navigate('/agents/new')}
              >
                Add agent
              </Button>
            )
          }
        />
      );
    return (
      <Panel>
        <AgentOverviewTable agents={data?.agents ?? []} loading={!data} />
      </Panel>
    );
  };

  return (
    <Page>
      <PageHeader
        title="Dashboard"
        description="Every agent, the ones that need attention first."
        icon={<LayoutDashboard className="size-5" />}
        actions={
          <>
            {data && (
              <span className="text-xs text-muted">
                Updated <LocalTime value={data.generatedAt} />
              </span>
            )}
            <Button icon={<RefreshCw className="size-4" />} onClick={reload} disabled={loading}>
              Refresh
            </Button>
          </>
        }
      />

      {data && error && (
        <p
          role="alert"
          className="rounded border border-high/40 bg-high/10 px-3 py-2 text-sm text-high"
        >
          Couldn't refresh, so these numbers are from <LocalTime value={data.generatedAt} />.{' '}
          {error}
        </p>
      )}

      <StatTiles
        className="grid-cols-2 sm:grid-cols-2 lg:grid-cols-4"
        loading={!data}
        stats={tiles(data)}
      />

      {content()}

      {data?.listFull && (
        <p className="text-sm text-muted">
          Only the first {data.agents.length} agents are shown. There may be more.
        </p>
      )}
      {!!data?.otherOpenAlerts && (
        <p className="text-sm text-muted">{otherAlertsText(data.otherOpenAlerts)}</p>
      )}
    </Page>
  );
};
