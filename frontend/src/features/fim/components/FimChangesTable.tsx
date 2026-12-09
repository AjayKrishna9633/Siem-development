import React from 'react';
import { Table, THead, Th, Tr, Td } from '@/components/ui/Table.tsx';
import { TableStatusRow } from '@/components/common/TableStatusRow.tsx';
import { RelativeTime } from '@/components/common/RelativeTime.tsx';
import { cn } from '@/lib/cn.ts';
import { describeChange } from '../utils/fim.ts';
import type { IFimChange } from '../types/fim.types.ts';
import { ChangeBadge } from './ChangeBadge.tsx';

interface IFimChangesTableProps {
  changes: IFimChange[];
  loading: boolean;
  refreshing: boolean;
  emptyText: string;
  selectedId: string | null;
  onSelect: (change: IFimChange) => void;
  onFilterAgent: (change: IFimChange) => void;
}

export const FimChangesTable: React.FC<IFimChangesTableProps> = ({
  changes,
  loading,
  refreshing,
  emptyText,
  selectedId,
  onSelect,
  onFilterAgent,
}) => (
  <div className="overflow-x-auto">
    <Table aria-label="File changes" aria-busy={loading || refreshing} className="min-w-[52rem]">
      <THead>
        <tr>
          <Th>Time</Th>
          <Th>Change</Th>
          <Th>File</Th>
          <Th>What changed</Th>
          <Th>Agent</Th>
        </tr>
      </THead>
      <tbody className={cn(refreshing && 'opacity-60 transition-opacity')}>
        {loading && (
          <TableStatusRow colSpan={5} mono>
            Loading file changes…
          </TableStatusRow>
        )}
        {!loading && changes.length === 0 && (
          <TableStatusRow colSpan={5}>{emptyText}</TableStatusRow>
        )}
        {!loading &&
          changes.map((change) => (
            <Tr
              key={change.id}
              selected={change.id === selectedId}
              tabIndex={0}
              aria-label={`${describeChange(change)}: ${change.path} on ${change.agent.name}. Open details`}
              onClick={() => onSelect(change)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onSelect(change);
                }
              }}
              className="cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent/70"
            >
              <Td className="whitespace-nowrap font-mono text-xs text-muted">
                <RelativeTime value={change.time} />
              </Td>
              <Td>
                <ChangeBadge change={change.change} />
              </Td>
              <Td>
                <p
                  className="max-w-[26rem] truncate font-mono text-xs text-ink"
                  title={change.path}
                >
                  {change.path}
                </p>
              </Td>
              <Td className="text-sm">
                {describeChange(change)}
                {change.who?.user && (
                  <span className="block text-xs text-muted">by {change.who.user}</span>
                )}
              </Td>
              <Td>
                <button
                  type="button"
                  title="Show only this agent's changes"
                  onClick={(e) => {
                    e.stopPropagation();
                    onFilterAgent(change);
                  }}
                  className="max-w-[12rem] truncate text-left text-ink hover:text-accent hover:underline"
                >
                  {change.agent.name}
                </button>
              </Td>
            </Tr>
          ))}
      </tbody>
    </Table>
  </div>
);
