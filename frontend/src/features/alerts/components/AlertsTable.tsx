import React from 'react';
import { SeverityBadge } from '@/components/ui/Badge.tsx';
import { Table, THead, Th, Tr, Td } from '@/components/ui/Table.tsx';
import { TableStatusRow } from '@/components/common/TableStatusRow.tsx';
import { RelativeTime } from '@/components/common/RelativeTime.tsx';
import { cn } from '@/lib/cn.ts';
import type { IAlert } from '../types/alert.types.ts';
import { AlertStatusBadge, EscalatedBadge } from './AlertBadges.tsx';
import { alertTitle, ruleLabel } from '../utils/workflow.ts';

interface IAlertsTableProps {
  alerts: IAlert[];
  loading: boolean;
  refreshing: boolean;
  emptyText: string;
  selectedId: string | null;
  onSelect: (alert: IAlert) => void;
}

const COLUMNS = 7;

export const AlertsTable: React.FC<IAlertsTableProps> = ({
  alerts,
  loading,
  refreshing,
  emptyText,
  selectedId,
  onSelect,
}) => (
  <div className="overflow-x-auto">
    <Table aria-label="Alerts" aria-busy={loading || refreshing} className="min-w-[60rem]">
      <THead>
        <tr>
          <Th>Last seen</Th>
          <Th>Severity</Th>
          <Th>Alert</Th>
          <Th>Agent</Th>
          <Th className="text-right">Events</Th>
          <Th>Status</Th>
          <Th>Assignee</Th>
        </tr>
      </THead>
      <tbody className={cn(refreshing && 'opacity-60 transition-opacity')}>
        {loading && (
          <TableStatusRow colSpan={COLUMNS} mono>
            Loading alerts…
          </TableStatusRow>
        )}
        {!loading && alerts.length === 0 && (
          <TableStatusRow colSpan={COLUMNS}>{emptyText}</TableStatusRow>
        )}
        {!loading &&
          alerts.map((alert) => (
            <AlertRow
              key={alert.id}
              alert={alert}
              selected={alert.id === selectedId}
              onSelect={onSelect}
            />
          ))}
      </tbody>
    </Table>
  </div>
);

const AlertRow: React.FC<{
  alert: IAlert;
  selected: boolean;
  onSelect: (alert: IAlert) => void;
}> = ({ alert, selected, onSelect }) => {
  const title = alertTitle(alert);
  const agent = alert.agent.name ?? alert.agent.id ?? alert.groupKey ?? 'No agent';
  return (
    <Tr
      selected={selected}
      tabIndex={0}
      aria-label={`${title}, ${alert.severity}, on ${agent}. Open details`}
      onClick={() => onSelect(alert)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onSelect(alert);
        }
      }}
      className="cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent/70"
    >
      <Td className="whitespace-nowrap font-mono text-xs text-muted">
        <RelativeTime value={alert.lastSeen} />
      </Td>
      <Td>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <SeverityBadge severity={alert.severity} variant="outline" />
          {alert.rule.level !== null && (
            <span className="font-mono text-[11px] text-muted" title="Wazuh rule level">
              {alert.rule.level}
            </span>
          )}
        </span>
      </Td>
      <Td>
        <p className="max-w-[26rem] truncate text-ink" title={title}>
          {title}
        </p>
        <p className="font-mono text-[11px] text-muted">{ruleLabel(alert)}</p>
      </Td>
      <Td>
        <p className="max-w-[12rem] truncate text-ink">{agent}</p>
        {alert.agent.id && <p className="font-mono text-[11px] text-muted">{alert.agent.id}</p>}
      </Td>
      <Td className="text-right font-mono text-xs text-ink">{alert.count}</Td>
      <Td>
        <span className="flex flex-wrap items-center gap-1">
          <AlertStatusBadge status={alert.status} />
          {alert.escalated && <EscalatedBadge />}
        </span>
      </Td>
      <Td className="text-sm">
        {alert.assignee ? (
          <span className="text-ink">{alert.assignee.name}</span>
        ) : (
          <span className="text-muted">Unassigned</span>
        )}
      </Td>
    </Tr>
  );
};
