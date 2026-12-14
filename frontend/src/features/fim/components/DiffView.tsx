import React from 'react';
import { cn } from '@/lib/cn.ts';
import { diffLines } from '../utils/fim.ts';
import type { FimDiff } from '../types/fim.types.ts';

const NOTE: Record<Exclude<FimDiff['kind'], 'diff' | 'other'>, string> = {
  'metadata-only': 'The content is the same: only the details above changed.',
  withheld:
    "The content isn't recorded for this file, so it never leaves the host (it may hold secrets). The hashes still show that it changed.",
};

// What changed in the file's content, when Wazuh recorded it.
export const DiffView: React.FC<{ diff: FimDiff | null; thing?: string }> = ({
  diff,
  thing = 'file',
}) => {
  if (!diff && thing !== 'file') {
    return (
      <p className="text-sm text-muted">
        The changed data of this {thing} wasn't recorded. The hashes show whether it changed.
      </p>
    );
  }
  if (!diff) {
    return (
      <p className="text-sm text-muted">
        The changed lines weren't recorded: SIEMple keeps them only for selected config files, and a
        Linux host needs the diff tool installed. The hashes show whether the content changed.
      </p>
    );
  }
  if (diff.kind === 'metadata-only' || diff.kind === 'withheld') {
    return (
      <p className="text-sm text-muted">{NOTE[diff.kind].replace('this file', `this ${thing}`)}</p>
    );
  }
  if (diff.kind === 'other') {
    return <p className="whitespace-pre-wrap break-words text-sm text-muted">{diff.text}</p>;
  }
  return (
    <pre
      aria-label="Changed lines"
      className="max-h-80 overflow-auto rounded border border-line-strong bg-canvas py-2 font-mono text-xs"
    >
      {diffLines(diff.text).map((line, i) => (
        <div
          key={i}
          className={cn(
            'whitespace-pre-wrap break-all px-3',
            line.kind === 'added' && 'bg-success/10 text-success',
            line.kind === 'removed' && 'bg-high/10 text-high line-through decoration-high/40',
            line.kind === 'hunk' && 'pt-1 text-subtle',
            line.kind === 'context' && 'text-ink',
          )}
        >
          <span aria-hidden className="mr-2 select-none text-subtle">
            {line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}
          </span>
          <span className="sr-only">
            {line.kind === 'added' ? 'Added: ' : line.kind === 'removed' ? 'Removed: ' : ''}
          </span>
          {line.text}
        </div>
      ))}
    </pre>
  );
};
