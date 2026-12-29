import React from 'react';
import { cn } from '@/lib/cn.ts';
import type { CoverageState, ICoverageCell } from '../types/mitre.types.ts';
import { COVERAGE_LABELS } from '../utils/coverage.ts';
import { TechniqueName } from './TechniqueName.tsx';

// Not the severity colors: they say how bad an alert is.
const STYLES: Record<CoverageState, { box: string; edge: string; name: string; label: string }> = {
  alerts: {
    box: 'border-accent/40 bg-accent/10',
    edge: 'bg-accent',
    name: 'text-ink',
    label: 'text-accent',
  },
  events: {
    box: 'border-line-strong bg-surface',
    edge: 'bg-subtle',
    name: 'text-ink',
    label: 'text-muted',
  },
  unknown: { box: 'border-dashed border-line-strong', edge: '', name: 'text-muted', label: '' },
  none: { box: 'border-transparent', edge: '', name: 'text-subtle', label: '' },
};

interface ICoverageCellProps {
  cell: ICoverageCell;
  selected: boolean;
  onOpen: (id: string) => void;
}

export const CoverageCell: React.FC<ICoverageCellProps> = ({ cell, selected, onOpen }) => {
  const { id, name, state } = cell;
  const style = STYLES[state];
  return (
    <button
      type="button"
      onClick={() => onOpen(id)}
      aria-label={`${name ?? 'Unknown technique'}, ${id}: ${COVERAGE_LABELS[state]}`}
      className={cn(
        'relative block w-full rounded border py-2 pl-3.5 pr-2.5 text-left transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
        style.box,
        selected && 'border-accent',
      )}
    >
      <span className={cn('absolute inset-y-0 left-0 w-1 rounded-l', style.edge)} />
      <span className={cn('block break-words text-xs font-medium', style.name)}>
        <TechniqueName name={name} />
      </span>
      <span className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2 text-[11px] text-subtle">
        <span className="font-mono">{id}</span>
        <span className={style.label}>{COVERAGE_LABELS[state]}</span>
      </span>
    </button>
  );
};
