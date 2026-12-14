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

const ROW =
  'cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent/70';

// Enter and Space act like a click, unless a button inside the row has the focus.
const onActivate = (act: () => void) => (e: React.KeyboardEvent) => {
  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    act();
  }
};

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
    <div className="min-w-0 font-mono text-xs" title={[path, valueName].filter(Boolean).join('\n')}>
      <p className="truncate text-ink">{name}</p>
      <p className="flex text-muted">
        <span className="truncate">{head}</span>
        <span className="max-w-full shrink-0 truncate">{tail}</span>
      </p>
    </div>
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
    tabIndex={0}
    aria-label={`${describeChange(change)}: ${change.path}${change.valueName ? `, value ${change.valueName}` : ''} on ${change.agent.name}. Open details`}
    onClick={() => onSelect(change)}
    onKeyDown={onActivate(() => onSelect(change))}
    className={cn(ROW, nested && 'bg-canvas/40')}
  >
    <Td className="whitespace-nowrap font-mono text-xs text-muted">
      <ChangeTime value={change.time} />
    </Td>
    <Td>
      <ChangeBadge change={change.change} />
    </Td>
    <Td className={cn('w-full max-w-0', nested && 'pl-10')}>
      <PathCell path={change.path} valueName={change.valueName} />
    </Td>
    <Td className="whitespace-nowrap text-sm">
      {describeChange(change)}
      {change.who?.user && <span className="block text-xs text-muted">by {change.who.user}</span>}
    </Td>
    <Td>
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
      <Tr
        tabIndex={0}
        aria-expanded={open}
        aria-label={`${count} under ${first.path} on ${first.agent.name}`}
        onClick={toggle}
        onKeyDown={onActivate(toggle)}
        className={ROW}
      >
        <Td className="whitespace-nowrap font-mono text-xs text-muted">
          <ChangeTime value={first.time} />
        </Td>
        <Td>
          <span className="flex gap-1">
            {[...new Set(changes.map((c) => c.change))].map((type) => (
              <ChangeBadge key={type} change={type} />
            ))}
          </span>
        </Td>
        <Td className="w-full max-w-0">
          <div className="flex items-center gap-2">
            <Chevron aria-hidden className="size-4 shrink-0 text-muted" />
            <PathCell path={first.path} valueName={null} />
          </div>
        </Td>
        <Td className="whitespace-nowrap text-sm">{count}</Td>
        <Td>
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
