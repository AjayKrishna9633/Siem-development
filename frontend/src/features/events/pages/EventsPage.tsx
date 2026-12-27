import React, { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Panel } from '@/components/ui/Panel.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { CursorPager } from '@/components/common/CursorPager.tsx';
import { useRemote } from '@/hooks/useRemote.ts';
import { agentsService } from '@/features/agents';
import { EventDetailDrawer } from '../components/EventDetailDrawer.tsx';
import { EventFilters, type IAgentOption } from '../components/EventFilters.tsx';
import { EventsTable } from '../components/EventsTable.tsx';
import { useEvent } from '../hooks/useEvent.ts';
import { useEventList } from '../hooks/useEventList.ts';
import {
  filtersFromParams,
  filtersToParams,
  hasActiveFilters,
  isEventId,
  rangeError,
  toQuery,
} from '../utils/filters.ts';
import type { IEvent, IEventFilters } from '../types/event.types.ts';

const OPEN_EVENT_PARAM = 'event';

export const EventsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => filtersFromParams(searchParams), [searchParams]);
  const rawEventId = searchParams.get(OPEN_EVENT_PARAM);
  const eventId = rawEventId && isEventId(rawEventId) ? rawEventId : null;

  const blockedReason = rangeError(filters, new Date());
  const filtersKey = filtersToParams(filters).toString();
  const list = useEventList(filtersKey, () => toQuery(filters, new Date()), blockedReason);
  const opened = useEvent(eventId);

  const fetchAgents = useCallback(() => agentsService.list(), []);
  const { data: agentList } = useRemote(fetchAgents, 'Failed to load agents.');

  // Agents from Wazuh, plus any seen in events (removed agents keep their events).
  const agents = useMemo<IAgentOption[]>(() => {
    const byId = new Map<string, string>();
    agentList?.forEach((a) => byId.set(a.wazuhId, a.name));
    list.events.forEach((e) => {
      if (!byId.has(e.agent.id)) byId.set(e.agent.id, e.agent.name);
    });
    if (filters.agentId && !byId.has(filters.agentId)) {
      byId.set(filters.agentId, `Agent ${filters.agentId}`);
    }
    return [...byId]
      .map(([id, name]) => ({ id, label: `${name} (${id})` }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [agentList, list.events, filters.agentId]);

  const setFilters = (next: IEventFilters) =>
    setSearchParams(filtersToParams(next), { replace: true });

  const updateFilters = (patch: Partial<IEventFilters>) => {
    const next = { ...filters, ...patch };
    if (patch.range === 'custom' && filters.range !== 'custom' && !patch.from && !patch.to) {
      const now = new Date();
      next.from = toQuery(filters, now).from;
      next.to = now.toISOString();
    }
    setFilters(next);
  };

  const openEvent = (event: IEvent) => {
    const params = filtersToParams(filters);
    params.set(OPEN_EVENT_PARAM, event.id);
    setSearchParams(params, { replace: true });
  };

  const active = hasActiveFilters(filters);
  const showError = !!list.error && !blockedReason;

  return (
    <Page>
      <PageHeader
        crumbs={[{ label: 'Events' }]}
        title="Events"
        description="Security events from your agents: the Wazuh alerts SIEMple has stored."
      />

      <Panel className="bg-raised/30">
        <EventFilters
          filters={filters}
          onChange={updateFilters}
          onClear={() => setSearchParams(new URLSearchParams(), { replace: true })}
          onRefresh={list.reload}
          agents={agents}
          loading={list.firstLoad || list.refreshing}
          hasActiveFilters={active}
          rangeError={blockedReason}
        />

        {showError ? (
          <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <p className="text-sm text-high">{list.error}</p>
            <Button size="sm" variant="outline" onClick={list.reload}>
              Try again
            </Button>
          </div>
        ) : (
          <EventsTable
            events={blockedReason ? [] : list.events}
            loading={list.firstLoad && !blockedReason}
            refreshing={list.refreshing}
            selectedId={eventId}
            emptyText={
              blockedReason
                ? 'Choose a valid time range to see events.'
                : active
                  ? 'No events match these filters.'
                  : 'No events in this period. Agents send them as things happen on their hosts.'
            }
            onSelect={openEvent}
            onFilterAgent={(event) => updateFilters({ agentId: event.agent.id })}
          />
        )}

        <CursorPager
          label="Event pages"
          noun={{ one: 'event', many: 'events' }}
          pageNumber={list.pageNumber}
          count={blockedReason || showError ? 0 : list.events.length}
          hasNewer={list.hasNewer}
          hasOlder={list.hasOlder && !showError}
          busy={list.firstLoad || list.refreshing}
          onNewer={list.newer}
          onOlder={list.older}
        />
      </Panel>

      {eventId && (
        <EventDetailDrawer
          event={opened.event}
          loading={opened.loading}
          error={opened.error}
          onClose={() => setFilters(filters)}
          onFilterGroup={(group) => setFilters({ ...filters, group })}
        />
      )}
    </Page>
  );
};
