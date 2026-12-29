import React from 'react';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { cn } from '@/lib/cn.ts';
import { MITRE_TACTICS, MITRE_VERSION } from '../constants/mitreTactics.ts';
import type { IMatrix, MatrixView } from '../types/mitre.types.ts';
import { TechniqueCell } from './TechniqueCell.tsx';

// On a phone the columns become a list, without the tactics that have no alerts.
const GRID =
  'flex flex-col gap-4 p-3 md:grid md:grid-flow-col md:auto-cols-[minmax(9.75rem,1fr)] md:gap-2 md:p-0';

const ColumnHeader: React.FC<{ id: string; name: string; note: React.ReactNode }> = ({
  id,
  name,
  note,
}) => (
  <header className="border-b border-line-strong bg-raised px-2.5 py-2 md:sticky md:top-0 md:z-10">
    <h2 id={`tactic-${id}`} className="whitespace-nowrap text-xs font-semibold text-ink">
      {name}
    </h2>
    <p className="font-mono text-[11px] text-muted">{note}</p>
  </header>
);

export const MatrixSkeleton: React.FC = () => (
  <div className={cn(GRID, 'overflow-hidden')} role="status" aria-label="Loading the matrix">
    {MITRE_TACTICS.map(({ id, name }) => (
      <div key={id}>
        <ColumnHeader id={id} name={name} note="—" />
        <div className="space-y-1.5 p-1.5">
          {[0, 1, 2].map((row) => (
            <div key={row} className="h-14 animate-pulse rounded bg-raised/60" />
          ))}
        </div>
      </div>
    ))}
  </div>
);

interface IMitreMatrixProps {
  matrix: IMatrix;
  view: MatrixView;
  refreshing: boolean;
  selectedId: string | null;
  onOpen: (id: string) => void;
}

export const MitreMatrix: React.FC<IMitreMatrixProps> = ({
  matrix,
  view,
  refreshing,
  selectedId,
  onOpen,
}) => {
  const quiet = matrix.columns.filter((column) => column.seen === 0);
  return (
    <div className={cn('transition-opacity', refreshing && 'opacity-60')} aria-busy={refreshing}>
      {(matrix.seen > 0 || view === 'all') && (
        // Focusable, so the keyboard can scroll it.
        <div
          role="region"
          aria-label="MITRE ATT&CK matrix"
          tabIndex={0}
          className={cn(
            GRID,
            'focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent/70 md:max-h-[calc(100vh-17rem)] md:overflow-auto',
          )}
        >
          {(view === 'all'
            ? matrix.columns
            : matrix.columns.filter((column) => column.seen > 0)
          ).map((column) => (
            <section
              key={column.id}
              aria-labelledby={`tactic-${column.id}`}
              className={cn(column.seen === 0 && 'max-md:hidden')}
            >
              <ColumnHeader
                id={column.id}
                name={column.name}
                note={
                  column.seen === 0
                    ? 'No alerts'
                    : `${column.seen} technique${column.seen === 1 ? '' : 's'}`
                }
              />
              <ul className="space-y-1.5 p-1.5">
                {column.cells
                  .filter((cell) => view === 'all' || cell.count > 0)
                  .map((cell) => (
                    <li key={cell.id} className={cn(cell.count === 0 && 'max-md:hidden')}>
                      <TechniqueCell
                        cell={cell}
                        selected={cell.id === selectedId}
                        onOpen={onOpen}
                      />
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {view === 'seen' && matrix.seen > 0 && quiet.length > 0 && (
        <p className="border-t border-line px-3 py-2 text-xs text-muted">
          No alerts in: {quiet.map((column) => column.name).join(', ')}.
        </p>
      )}

      {matrix.other.length > 0 && (
        <section aria-labelledby="other-techniques" className="border-t border-line p-3">
          <h2 id="other-techniques">
            <MonoLabel>Other techniques</MonoLabel>
          </h2>
          <p className="mb-2 text-xs text-muted">
            These have no place in ATT&amp;CK {MITRE_VERSION}: MITRE retired them, or they are
            newer.
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {matrix.other.map((cell) => (
              <li key={cell.id} className="w-40">
                <TechniqueCell cell={cell} selected={cell.id === selectedId} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
