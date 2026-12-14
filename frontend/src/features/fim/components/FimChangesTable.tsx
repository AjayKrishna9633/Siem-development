import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { format, formatDistanceStrict, isSameDay } from 'date-fns';
import { Table, THead, Th, Tr, Td } from '@/components/ui/Table.tsx';
import { TableStatusRow } from '@/components/common/TableStatusRow.tsx';
import { useNow } from '@/hooks/useNow.ts';
import { cn } from '@/lib/cn.ts';
import { describeChange, groupChanges, splitPath, type IFimChangeGroup } from '../utils/fim.ts';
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

// Below md each row is a small card: the file first, then time, change and agent on one line.
const ROW =
  'cursor-pointer max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:px-4 max-md:py-2';
const CELL = 'max-md:px-0 max-md:py-1';
const FILE_CELL =
  'w-full max-w-0 max-md:order-first max-md:max-w-full max-md:basis-full max-md:px-0 max-md:py-1';
const SKELETON_ROWS = 8;
const OPEN_BUTTON =
  'block w-full min-w-0 rounded-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent';

// The clock time, so rows from the same scan can be told apart; how long ago is on hover.
const ChangeTime: React.FC<{ value: string }> = ({ value }) => {
  const now = useNow();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return <span>—</span>;
  return (
    <time
      dateTime={date.toISOString()}
      title={formatDistanceStrict(date, now, { addSuffix: true })}
    >
      {format(date, isSameDay(date, now) ? 'HH:mm:ss' : 'MMM d, HH:mm:ss')}
    </time>
  );
};

const PathCell: React.FC<{ path: string; valueName: string | null }> = ({ path, valueName }) => {
  const { name, head, tail } = splitPath(path, valueName);
  return (
    <span
      className="block min-w-0 font-mono text-xs"
      title={[path, valueName].filter(Boolean).join('\n')}
    >
      <span className="block truncate text-ink">{name}</span>
      <span className="flex text-muted">
        <span className="truncate">{head}</span>
        <span className="max-w-full shrink-0 truncate">{tail}</span>
      </span>
    </span>
  );
};

const AgentButton: React.FC<{ change: IFimChange; onClick: (change: IFimChange) => void }> = ({
  change,
  onClick,
}) => (
  <button
    type="button"
    title="Show only this agent's changes"
    onClick={(e) => {
      e.stopPropagation();
      onClick(change);
    }}
    className="max-w-[12rem] truncate text-left text-ink hover:text-accent hover:underline"
  >
    {change.agent.name}
  </button>
);

type RowHandlers = Pick<IFimChangesTableProps, 'selectedId' | 'onSelect' | 'onFilterAgent'>;

const ChangeRow: React.FC<RowHandlers & { change: IFimChange; nested?: boolean }> = ({
  change,
  nested,
  selectedId,
  onSelect,
  onFilterAgent,
}) => (
  <Tr
    selected={change.id === selectedId}
    onClick={() => onSelect(change)}
    className={cn(ROW, nested && 'bg-canvas/40')}
  >
    <Td className={cn(CELL, 'whitespace-nowrap font-mono text-xs text-muted')}>
      <ChangeTime value={change.time} />
    </Td>
    <Td className={CELL}>
      <ChangeBadge change={change.change} />
    </Td>
    <Td className={cn(FILE_CELL, nested && 'pl-10 max-md:pl-6')}>
      <button
        type="button"
        aria-label={`${describeChange(change)}: ${change.path}${change.valueName ? `, value ${change.valueName}` : ''} on ${change.agent.name}. Open details`}
        className={OPEN_BUTTON}
      >
        <PathCell path={change.path} valueName={change.valueName} />
      </button>
    </Td>
    <Td className={cn(CELL, 'whitespace-nowrap text-sm')}>
      {describeChange(change)}
      {change.who?.user && <span className="block text-xs text-muted">by {change.who.user}</span>}
    </Td>
    <Td className={CELL}>
      <AgentButton change={change} onClick={onFilterAgent} />
    </Td>
  </Tr>
);

// Several changes to one registry key in the same minute, folded until asked for.
const GroupRows: React.FC<RowHandlers & { group: IFimChangeGroup }> = ({ group, ...handlers }) => {
  const [toggled, setToggled] = useState<boolean | null>(null);
  const { changes } = group;
  const first = changes[0]!;
  // Open by itself when it holds the change in the drawer (a shared link).
  const open = toggled ?? changes.some((c) => c.id === handlers.selectedId);
  const toggle = () => setToggled(!open);
  const Chevron = open ? ChevronDown : ChevronRight;
  const count = `${changes.length} changes`;

  return (
    <>
      <Tr onClick={toggle} className={ROW}>
        <Td className={cn(CELL, 'whitespace-nowrap font-mono text-xs text-muted')}>
          <ChangeTime value={first.time} />
        </Td>
        <Td className={CELL}>
          <span className="flex gap-1">
            {[...new Set(changes.map((c) => c.change))].map((type) => (
              <ChangeBadge key={type} change={type} />
            ))}
          </span>
        </Td>
        <Td className={FILE_CELL}>
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${count} under ${first.path} on ${first.agent.name}`}
            className={cn(OPEN_BUTTON, 'flex items-center gap-2')}
          >
            <Chevron aria-hidden className="size-4 shrink-0 text-muted" />
            <PathCell path={first.path} valueName={null} />
          </button>
        </Td>
        <Td className={cn(CELL, 'whitespace-nowrap text-sm')}>{count}</Td>
        <Td className={CELL}>
          <AgentButton change={first} onClick={handlers.onFilterAgent} />
        </Td>
      </Tr>
      {open &&
        changes.map((change) => <ChangeRow key={change.id} change={change} nested {...handlers} />)}
    </>
  );
};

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
    <Table
      aria-label="File changes"
      aria-busy={loading || refreshing}
      className="max-md:block md:min-w-[52rem]"
    >
      <THead className="max-md:hidden">
        <tr>
          <Th>Time</Th>
          <Th>Change</Th>
          <Th>File</Th>
          <Th>What changed</Th>
          <Th>Agent</Th>
        </tr>
      </THead>
      <tbody
        className={cn(
          'max-md:block max-md:[&_td]:block',
          refreshing && 'opacity-60 transition-opacity',
        )}
      >
        {loading &&
          Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <tr key={i} className="border-b border-line max-md:block">
              <td colSpan={5} className="h-13 px-4">
                {i === 0 && <span className="sr-only">Loading file changes…</span>}
                <span aria-hidden className="block h-4 animate-pulse rounded bg-raised" />
              </td>
            </tr>
          ))}
        {!loading && changes.length === 0 && (
          <TableStatusRow colSpan={5}>{emptyText}</TableStatusRow>
        )}
        {!loading &&
          groupChanges(changes).map((group) => {
            const handlers = { selectedId, onSelect, onFilterAgent };
            const only = group.changes.length === 1 ? group.changes[0] : undefined;
            return only ? (
              <ChangeRow key={only.id} change={only} {...handlers} />
            ) : (
              <GroupRows key={group.key} group={group} {...handlers} />
            );
          })}
      </tbody>
    </Table>
  </div>
);
