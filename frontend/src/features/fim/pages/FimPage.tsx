import React, { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Panel } from '@/components/ui/Panel.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { CursorPager } from '@/components/common/CursorPager.tsx';
import { useRemote } from '@/hooks/useRemote.ts';
import { agentsService } from '@/features/agents';
import { FimFilters, type IAgentOption } from '../components/FimFilters.tsx';
import { FimChangesTable } from '../components/FimChangesTable.tsx';
import { FimChangeDrawer } from '../components/FimChangeDrawer.tsx';
import { useFimChange, useFimChanges } from '../hooks/useFim.ts';
import {
  filtersFromParams,
  filtersToParams,
  hasActiveFilters,
  isChangeId,
  toQuery,
} from '../utils/fim.ts';
import type { IFimChange, IFimFilters } from '../types/fim.types.ts';

// Not 'change': that is the change-type filter.
const OPEN_PARAM = 'open';

export const FimPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => filtersFromParams(searchParams), [searchParams]);
  const rawId = searchParams.get(OPEN_PARAM);
  const openId = rawId && isChangeId(rawId) ? rawId : null;

  const key = filtersToParams(filters).toString();
  const list = useFimChanges(key, () => toQuery(filters, new Date()));
  const opened = useFimChange(openId);

  const fetchAgents = useCallback(() => agentsService.list(), []);
  const { data: agentList } = useRemote(fetchAgents, 'Failed to load agents.');
  const agents = useMemo<IAgentOption[]>(() => {
    const byId = new Map<string, string>();
    agentList?.forEach((a) => byId.set(a.wazuhId, a.name));
    list.changes.forEach((c) => {
      if (!byId.has(c.agent.id)) byId.set(c.agent.id, c.agent.name);
    });
    if (filters.agentId && !byId.has(filters.agentId))
      byId.set(filters.agentId, `Agent ${filters.agentId}`);
    return [...byId]
      .map(([id, name]) => ({ id, label: `${name} (${id})` }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [agentList, list.changes, filters.agentId]);

  const setFilters = (next: IFimFilters) =>
    setSearchParams(filtersToParams(next), { replace: true });
  const update = (patch: Partial<IFimFilters>) => setFilters({ ...filters, ...patch });
  const open = (change: IFimChange) => {
    const params = filtersToParams(filters);
    params.set(OPEN_PARAM, change.id);
    setSearchParams(params, { replace: true });
  };

  const active = hasActiveFilters(filters);

  return (
    <Page wide>
      <PageHeader
        crumbs={[{ label: 'File integrity' }]}
        title="File integrity"
        description="Files added, changed and deleted on your agents' monitored paths, with what changed."
      />
      <Panel className="bg-raised/30">
        <FimFilters
          key={filters.path ?? ''}
          filters={filters}
          onChange={update}
          onClear={() => setSearchParams(new URLSearchParams(), { replace: true })}
          onRefresh={list.reload}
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
          <FimChangesTable
            changes={list.changes}
            loading={list.firstLoad}
            refreshing={list.refreshing}
            selectedId={openId}
            emptyText={
              active
                ? 'No file changes match these filters.'
                : 'No file changes in this period. Monitored files are checked in real time or at each scan.'
            }
            onSelect={open}
            onFilterAgent={(change) => update({ agentId: change.agent.id })}
          />
        )}
        <CursorPager
          label="File change pages"
          noun={{ one: 'change', many: 'changes' }}
          pageNumber={list.pageNumber}
          count={list.error ? 0 : list.changes.length}
          hasNewer={list.hasNewer}
          hasOlder={list.hasOlder && !list.error}
          busy={list.firstLoad || list.refreshing}
          onNewer={list.newer}
          onOlder={list.older}
        />
      </Panel>

      {openId && (
        <FimChangeDrawer
          change={opened.change}
          loading={opened.loading}
          error={opened.error}
          onClose={() => setFilters(filters)}
          onShowFile={
            filters.path === opened.change?.path && filters.pathMode === 'file'
              ? undefined
              : (path) => setFilters({ ...filters, path, pathMode: 'file' })
          }
        />
      )}
    </Page>
  );
};
