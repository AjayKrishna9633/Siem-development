import React from 'react';
import { CodeChip } from '@/components/ui/Badge.tsx';
import { Table, THead, Th, Tr, Td } from '@/components/ui/Table.tsx';
import { TableStatusRow } from '@/components/common/TableStatusRow.tsx';
import { RelativeTime } from '@/components/common/RelativeTime.tsx';
import { cn } from '@/lib/cn.ts';
import type { IEvent } from '../types/event.types.ts';
import { EventSeverity } from './EventSeverity.tsx';

interface IEventsTableProps {
  events: IEvent[];
  loading: boolean;
  refreshing: boolean;
  emptyText: string;
  selectedId?: string | null;
  onSelect: (event: IEvent) => void;
  // Makes the agent's name a button that filters by it.
  onFilterAgent?: (event: IEvent) => void;
  // Off where every row is the same agent (the agent's own Events tab).
  showAgent?: boolean;
}

export const EventsTable: React.FC<IEventsTableProps> = ({
  events,
  loading,
  refreshing,
  emptyText,
  selectedId,
  onSelect,
  onFilterAgent,
  showAgent = !!onFilterAgent,
}) => {
  const columns = showAgent ? 6 : 5;
  return (
    <div className="overflow-x-auto">
      <Table aria-label="Events" aria-busy={loading || refreshing} className="min-w-[56rem]">
        <THead>
          <tr>
            <Th>Time</Th>
            <Th>Severity</Th>
            <Th>Event</Th>
            {showAgent && <Th>Agent</Th>}
            <Th>User / source</Th>
            <Th>MITRE</Th>
          </tr>
        </THead>
        <tbody className={cn(refreshing && 'opacity-60 transition-opacity')}>
          {loading && (
            <TableStatusRow colSpan={columns} mono>
              Loading events…
            </TableStatusRow>
          )}
          {!loading && events.length === 0 && (
            <TableStatusRow colSpan={columns}>{emptyText}</TableStatusRow>
          )}
          {!loading &&
            events.map((event) => (
              <EventRow
                key={event.id}
                event={event}
                selected={event.id === selectedId}
                onSelect={onSelect}
                onFilterAgent={onFilterAgent}
                showAgent={showAgent}
              />
            ))}
        </tbody>
      </Table>
    </div>
  );
};

const EventRow: React.FC<{
  event: IEvent;
  selected: boolean;
  onSelect: (event: IEvent) => void;
  onFilterAgent?: (event: IEvent) => void;
  showAgent: boolean;
}> = ({ event, selected, onSelect, onFilterAgent, showAgent }) => {
  const title = event.rule.description ?? `Rule ${event.rule.id}`;
  const who = event.srcUser ?? event.dstUser;
  return (
    <Tr
      selected={selected}
      tabIndex={0}
      aria-label={`${title}, level ${event.rule.level}, on ${event.agent.name}. Open details`}
      onClick={() => onSelect(event)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onSelect(event);
        }
      }}
      className="cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent/70"
    >
      <Td className="whitespace-nowrap font-mono text-xs text-muted">
        <RelativeTime value={event.time} />
      </Td>
      <Td>
        <EventSeverity level={event.rule.level} />
      </Td>
      <Td>
        <p className="max-w-[28rem] truncate text-ink" title={title}>
          {title}
        </p>
        <p className="font-mono text-[11px] text-muted">Rule {event.rule.id}</p>
      </Td>
      {showAgent && (
        <Td>
          {onFilterAgent ? (
            <button
              type="button"
              title="Show only this agent's events"
              onClick={(e) => {
                e.stopPropagation();
                onFilterAgent(event);
              }}
              className="max-w-[12rem] truncate text-left text-ink hover:text-accent hover:underline"
            >
              {event.agent.name}
            </button>
          ) : (
            <p className="max-w-[12rem] truncate text-ink">{event.agent.name}</p>
          )}
          <p className="font-mono text-[11px] text-muted">{event.agent.id}</p>
        </Td>
      )}
      <Td className="font-mono text-xs">
        {who || event.srcIp ? (
          <>
            {who && <p className="max-w-[12rem] truncate text-ink">{who}</p>}
            {event.srcIp && <p className="text-muted">{event.srcIp}</p>}
          </>
        ) : (
          <span className="text-muted">—</span>
        )}
      </Td>
      <Td>
        {event.rule.mitre.ids.length > 0 ? (
          <span className="flex flex-wrap gap-1">
            {event.rule.mitre.ids.map((id) => (
              <CodeChip key={id}>{id}</CodeChip>
            ))}
          </span>
        ) : (
          <span className="text-muted">—</span>
        )}
      </Td>
    </Tr>
  );
};
