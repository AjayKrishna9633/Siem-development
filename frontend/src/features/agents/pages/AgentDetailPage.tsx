import React, { useCallback } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, RefreshCw, Server } from 'lucide-react';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Panel } from '@/components/ui/Panel.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Tag } from '@/components/ui/Badge.tsx';
import { EmptyState } from '@/components/ui/Misc.tsx';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { useRemote } from '@/hooks/useRemote.ts';
import { can, useAuthStore } from '@/features/auth';
import { agentsService } from '../api/agentsApi.ts';
import { AgentStatusBadge } from '../components/AgentStatusBadge.tsx';
import { Facts, type IFact } from '../components/detail/Facts.tsx';
import { InventoryTabs, type IInventoryTab } from '../components/detail/InventoryTabs.tsx';
import { InventoryListTab } from '../components/detail/InventoryListTab.tsx';
import { NetworkTab } from '../components/detail/NetworkTab.tsx';
import { NoInventory } from '../components/detail/NoInventory.tsx';
import { OverviewTab } from '../components/detail/OverviewTab.tsx';
import { AgentDangerZone } from '../components/detail/AgentDangerZone.tsx';
import { AgentEventsPanel } from '@/features/events';
import { AgentFilesPanel } from '@/features/fim';
import { AgentScaPanel } from '@/features/sca';
import {
  HOTFIX_COLUMNS,
  PACKAGE_COLUMNS,
  PORT_COLUMNS,
  PROCESS_COLUMNS,
} from '../components/detail/inventoryColumns.tsx';
import { orDash } from '../utils/inventory.ts';
import type { IAgent } from '../types/agent.types.ts';

type TabKey =
  | 'overview'
  | 'events'
  | 'files'
  | 'sca'
  | 'network'
  | 'software'
  | 'ports'
  | 'processes'
  | 'updates';

const TABS: IInventoryTab<TabKey>[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'events', label: 'Events' },
  { key: 'files', label: 'Files' },
  { key: 'sca', label: 'Configuration assessment' },
  { key: 'network', label: 'Network' },
  { key: 'software', label: 'Software' },
  { key: 'ports', label: 'Ports' },
  { key: 'processes', label: 'Processes' },
];
// Only Windows reports installed updates (hotfixes).
const UPDATES_TAB: IInventoryTab<TabKey> = { key: 'updates', label: 'Windows updates' };

const summaryFacts = (agent: IAgent): IFact[] => [
  { label: 'Status', value: <AgentStatusBadge status={agent.status} /> },
  { label: 'Agent ID', value: agent.wazuhId, mono: true },
  { label: 'IP address', value: orDash(agent.ip), mono: true },
  {
    label: 'Operating system',
    value: orDash([agent.os.name, agent.os.version].filter(Boolean).join(' ') || null),
  },
  { label: 'Agent version', value: orDash(agent.version), mono: true },
  {
    label: 'Groups',
    value:
      agent.groups.length === 0 ? (
        orDash(null)
      ) : (
        <span className="flex flex-wrap gap-1">
          {agent.groups.map((g) => (
            <Tag key={g}>{g}</Tag>
          ))}
        </span>
      ),
  },
  { label: 'Registered', value: <LocalTime value={agent.registeredAt} /> },
  { label: 'Last seen', value: <LocalTime value={agent.lastKeepAliveAt} empty="Never" /> },
];

const TabPanel: React.FC<{ agent: IAgent; tab: TabKey }> = ({ agent, tab }) => {
  const id = agent.wazuhId;
  switch (tab) {
    case 'overview':
      return <OverviewTab wazuhId={id} />;
    case 'events':
      return <AgentEventsPanel agentId={id} />;
    case 'files':
      return <AgentFilesPanel agentId={id} />;
    case 'sca':
      return <AgentScaPanel agentId={id} agentStatus={agent.status} />;
    case 'network':
      return <NetworkTab wazuhId={id} />;
    case 'software':
      return (
        <InventoryListTab
          wazuhId={id}
          section="packages"
          columns={PACKAGE_COLUMNS}
          rowKey={(p, i) => `${p.name}:${p.version ?? ''}:${p.architecture ?? ''}:${i}`}
          placeholder="Search software..."
          emptyText="No software reported"
        />
      );
    case 'ports':
      return (
        <InventoryListTab
          wazuhId={id}
          section="ports"
          columns={PORT_COLUMNS}
          rowKey={(p, i) =>
            `${p.protocol}:${p.localIp}:${p.localPort}:${p.remoteIp}:${p.remotePort}:${i}`
          }
          placeholder="Search ports..."
          emptyText="No open ports reported"
        />
      );
    case 'processes':
      return (
        <InventoryListTab
          wazuhId={id}
          section="processes"
          columns={PROCESS_COLUMNS}
          rowKey={(p) => String(p.pid)}
          placeholder="Search processes..."
          emptyText="No processes reported"
        />
      );
    case 'updates':
      return (
        <InventoryListTab
          wazuhId={id}
          section="hotfixes"
          columns={HOTFIX_COLUMNS}
          rowKey={(h) => h.id}
          placeholder="Search updates..."
          emptyText="No updates reported"
        />
      );
  }
};

export const AgentDetailPage: React.FC = () => {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);

  const fetchAgent = useCallback(() => agentsService.get(id), [id]);
  const { data: agent, loading, error, reload } = useRemote(fetchAgent, "Couldn't load the agent.");

  const crumbs = [{ label: 'Agents', to: '/agents' }, { label: agent?.name ?? id }];
  const backLink = (
    <Link
      to="/agents"
      className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline"
    >
      <ArrowLeft className="size-4" /> Back to agents
    </Link>
  );

  if (loading && agent === null && !error) {
    return (
      <Page>
        <PageHeader title="Agent" crumbs={crumbs} icon={<Server className="size-5" />} />
        <p className="font-mono text-xs text-muted">LOADING AGENT...</p>
      </Page>
    );
  }

  if (error) {
    return (
      <Page>
        <PageHeader title="Agent" crumbs={crumbs} icon={<Server className="size-5" />} />
        <p
          role="alert"
          className="rounded border border-high/40 bg-high/10 px-3 py-2 text-sm text-high"
        >
          {error}
        </p>
        {backLink}
      </Page>
    );
  }

  if (!agent) {
    return (
      <Page>
        <PageHeader title="Agent" crumbs={crumbs} icon={<Server className="size-5" />} />
        <EmptyState
          icon={<Server className="size-6" />}
          title="Agent not found"
          description="Wazuh has no agent with this ID. It may have been removed."
          action={backLink}
        />
      </Page>
    );
  }

  const tabs = agent.os.platform === 'windows' ? [...TABS, UPDATES_TAB] : TABS;
  const requested = params.get('tab');
  const tab = tabs.find((t) => t.key === requested)?.key ?? 'overview';
  // Kept in the URL, so reloading or sharing the link opens the same tab.
  const select = (key: TabKey) =>
    setParams(key === 'overview' ? {} : { tab: key }, { replace: true });

  return (
    <Page>
      <PageHeader
        title={agent.name}
        crumbs={crumbs}
        icon={<Server className="size-5" />}
        actions={
          <Button icon={<RefreshCw className="size-4" />} onClick={reload} disabled={loading}>
            Refresh
          </Button>
        }
      />

      <Panel>
        <Facts
          facts={summaryFacts(agent)}
          className="sm:grid-cols-[minmax(7rem,auto)_1fr_minmax(7rem,auto)_1fr]"
        />
      </Panel>

      {agent.status === 'disconnected' && (
        <p
          role="status"
          className="rounded border border-high/40 bg-high/10 px-3 py-2 text-sm text-high"
        >
          This agent is disconnected. The inventory below is the last one it reported.
        </p>
      )}

      <Panel>
        <InventoryTabs tabs={tabs} active={tab} onSelect={select} idPrefix="agent-inventory" />
        <div
          role="tabpanel"
          id="agent-inventory-panel"
          aria-labelledby={`agent-inventory-tab-${tab}`}
        >
          {agent.status === 'never_connected' ? (
            <NoInventory />
          ) : (
            // Keyed, so each tab loads when it's opened and starts fresh.
            <TabPanel key={tab} agent={agent} tab={tab} />
          )}
        </div>
      </Panel>

      {can(user, 'agents.manage') && <AgentDangerZone agent={agent} />}
    </Page>
  );
};
