import React, { useState } from 'react';
import { Link } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { Segmented } from '@/components/ui/Form.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { FilterSelect } from '@/components/common/ListToolbar.tsx';
import { CursorPager } from '@/components/common/CursorPager.tsx';
import { cn } from '@/lib/cn.ts';
import type { Severity } from '@/lib/severity.ts';
import { SEVERITY_OPTIONS } from '../constants/events.ts';
import { filtersToParams, toQuery } from '../utils/filters.ts';
import { useEventList } from '../hooks/useEventList.ts';
import { useEvent } from '../hooks/useEvent.ts';
import type { EventRange, IEventFilters } from '../types/event.types.ts';
import { EventsTable } from './EventsTable.tsx';
import { EventDetailDrawer } from './EventDetailDrawer.tsx';

const RANGES: Exclude<EventRange, 'custom'>[] = ['1h', '24h', '7d', '30d'];

// One agent's events, for the agent detail page's Events tab. The full Events page has every
// filter; this keeps to range and severity, with a link across.
export const AgentEventsPanel: React.FC<{ agentId: string }> = ({ agentId }) => {
  const [range, setRange] = useState<Exclude<EventRange, 'custom'>>('24h');
  const [severity, setSeverity] = useState<Severity | undefined>();
  const [openId, setOpenId] = useState<string | null>(null);

  const filters: IEventFilters = { range, severity, agentId };
  const key = filtersToParams(filters).toString();
  const list = useEventList(key, () => toQuery(filters, new Date()));
  const opened = useEvent(openId);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
        <div className="flex items-center gap-2" role="group" aria-label="Time range">
          <MonoLabel>Range:</MonoLabel>
          <Segmented options={RANGES} value={range} onChange={setRange} />
        </div>
        <FilterSelect
          label="Severity"
          allLabel="All"
          value={severity ?? 'all'}
          options={SEVERITY_OPTIONS}
          className="w-40"
          onChange={(v) => setSeverity(v === 'all' ? undefined : (v as Severity))}
        />
        <Link
          to={`/events?${key}`}
          className="ml-auto text-xs text-muted hover:text-accent hover:underline"
        >
          Open in Events
        </Link>
        <button
          type="button"
          onClick={list.reload}
          className="text-muted hover:text-ink"
          aria-label="Refresh events"
        >
          <RefreshCw
            className={cn('size-3.5', (list.firstLoad || list.refreshing) && 'animate-spin')}
          />
        </button>
      </div>

      {list.error ? (
        <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
          <p className="text-sm text-high">{list.error}</p>
          <Button size="sm" variant="outline" onClick={list.reload}>
            Try again
          </Button>
        </div>
      ) : (
        <EventsTable
          events={list.events}
          loading={list.firstLoad}
          refreshing={list.refreshing}
          selectedId={openId}
          emptyText="No events from this agent in this period."
          onSelect={(event) => setOpenId(event.id)}
        />
      )}

      <CursorPager
        label="Event pages"
        noun={{ one: 'event', many: 'events' }}
        pageNumber={list.pageNumber}
        count={list.error ? 0 : list.events.length}
        hasNewer={list.hasNewer}
        hasOlder={list.hasOlder && !list.error}
        busy={list.firstLoad || list.refreshing}
        onNewer={list.newer}
        onOlder={list.older}
      />

      {openId && (
        <EventDetailDrawer
          event={opened.event}
          loading={opened.loading}
          error={opened.error}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
};
