import React from 'react';
import { CodeChip, SeverityBadge } from '@/components/ui/Badge.tsx';
import { Table, THead, Th, Tr, Td } from '@/components/ui/Table.tsx';
import { RelativeTime } from '@/components/common/RelativeTime.tsx';
import { TableStatusRow } from '@/components/common/TableStatusRow.tsx';
import { cn } from '@/lib/cn.ts';
import type { IRule } from '../types/rule.types.ts';
import { ruleShortForm } from '../utils/sentence.ts';
import { FailingBadge, RuleKindBadges, RuleStateBadge } from './RuleBadges.tsx';

interface IRulesTableProps {
  rules: IRule[];
  loading: boolean;
  refreshing: boolean;
  emptyText: string;
  selectedId: string | null;
  onSelect: (rule: IRule) => void;
}

const COLUMNS = 6;

export const RulesTable: React.FC<IRulesTableProps> = ({
  rules,
  loading,
  refreshing,
  emptyText,
  selectedId,
  onSelect,
}) => (
  <Table aria-label="Detection rules" aria-busy={loading || refreshing} className="min-w-[60rem]">
    <THead>
      <tr>
        <Th>Rule</Th>
        <Th>Severity</Th>
        <Th>MITRE</Th>
        <Th>Last fired</Th>
        <Th className="text-right">Alerts, 24 h</Th>
        <Th>State</Th>
      </tr>
    </THead>
    <tbody className={cn(refreshing && 'opacity-60 transition-opacity')}>
      {loading && (
        <TableStatusRow colSpan={COLUMNS} mono>
          Loading rules…
        </TableStatusRow>
      )}
      {!loading && rules.length === 0 && (
        <TableStatusRow colSpan={COLUMNS}>{emptyText}</TableStatusRow>
      )}
      {!loading &&
        rules.map((rule) => (
          <Tr
            key={rule.id}
            selected={rule.id === selectedId}
            tabIndex={0}
            aria-label={`${rule.name}, ${rule.severity}. Open details`}
            onClick={() => onSelect(rule)}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onSelect(rule);
              }
            }}
            className="cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent/70"
          >
            <Td>
              <span className="flex flex-wrap items-center gap-2">
                <span className="max-w-[22rem] truncate text-ink" title={rule.name}>
                  {rule.name}
                </span>
                <RuleKindBadges rule={rule} />
              </span>
              <p className="mt-0.5 font-mono text-[11px] text-muted">{ruleShortForm(rule)}</p>
            </Td>
            <Td>
              <SeverityBadge severity={rule.severity} variant="outline" />
            </Td>
            <Td>
              <span className="flex max-w-[14rem] flex-wrap gap-1">
                {rule.mitreIds.map((id) => (
                  <CodeChip key={id}>{id}</CodeChip>
                ))}
              </span>
            </Td>
            <Td className="whitespace-nowrap font-mono text-xs text-muted">
              {rule.lastFiredAt ? <RelativeTime value={rule.lastFiredAt} /> : 'Never'}
            </Td>
            <Td className="text-right font-mono text-xs text-ink">{rule.recentAlerts}</Td>
            <Td>
              <span className="flex items-center gap-2">
                <RuleStateBadge rule={rule} />
                {rule.failing && <FailingBadge />}
              </span>
            </Td>
          </Tr>
        ))}
    </tbody>
  </Table>
);
