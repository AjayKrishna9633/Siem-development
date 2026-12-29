import React from 'react';
import { cn } from '@/lib/cn.ts';
import { severityBg, severityText } from '@/lib/severity.ts';
import type { IMatrixCell } from '../types/mitre.types.ts';
import { alertCount } from '../utils/matrix.ts';

interface ITechniqueCellProps {
  cell: IMatrixCell;
  selected: boolean;
  onOpen: (id: string) => void;
}

// "Deobfuscate/Decode" is wider than a column, so a line may end after a slash.
const withBreaks = (name: string) =>
  name.split('/').map((part, index) => (
    <React.Fragment key={index}>
      {index > 0 && (
        <>
          /<wbr />
        </>
      )}
      {part}
    </React.Fragment>
  ));

export const TechniqueCell: React.FC<ITechniqueCellProps> = ({ cell, selected, onOpen }) => {
  const { id, name, count, worst } = cell;
  if (!worst) {
    return (
      <div className="px-3 py-2 text-xs text-subtle">
        <span className="block break-words">{name && withBreaks(name)}</span>
        <span className="font-mono text-[11px]">{id}</span>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(id)}
      aria-label={`${name ?? 'Unknown technique'}, ${id}: ${alertCount(count)}, worst severity ${worst}`}
      className={cn(
        'relative block w-full rounded border bg-surface py-2 pl-3.5 pr-2.5 text-left transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
        selected ? 'border-accent' : 'border-line-strong',
      )}
    >
      <span className={cn('absolute inset-y-0 left-0 w-1 rounded-l', severityBg[worst])} />
      <span className="block break-words text-xs font-medium text-ink">
        {name ? withBreaks(name) : 'Unknown technique'}
      </span>
      <span className="mt-1 flex items-baseline justify-between gap-2 font-mono text-[11px] text-muted">
        {id}
        <span className={cn('text-sm font-semibold', severityText[worst])}>{count}</span>
      </span>
    </button>
  );
};
