import React from 'react';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { cn } from '@/lib/cn.ts';
import { MITRE_TACTICS, MITRE_VERSION } from '../constants/mitreTactics.ts';

// On a phone the columns become a list.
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

// Focusable, so the keyboard can scroll it.
export const MatrixGrid: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div
    role="region"
    aria-label="MITRE ATT&CK matrix"
    tabIndex={0}
    className={cn(
      GRID,
      'focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent/70 md:max-h-[calc(100vh-17rem)] md:overflow-auto',
    )}
  >
    {children}
  </div>
);

interface IMatrixColumnProps {
  id: string;
  name: string;
  note: string;
  hiddenOnPhone: boolean;
  children: React.ReactNode;
}

export const MatrixColumn: React.FC<IMatrixColumnProps> = ({
  id,
  name,
  note,
  hiddenOnPhone,
  children,
}) => (
  <section aria-labelledby={`tactic-${id}`} className={cn(hiddenOnPhone && 'max-md:hidden')}>
    <ColumnHeader id={id} name={name} note={note} />
    <ul className="space-y-1.5 p-1.5">{children}</ul>
  </section>
);

export const OtherTechniques: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <section aria-labelledby="other-techniques" className="border-t border-line p-3">
    <h2 id="other-techniques">
      <MonoLabel>Other techniques</MonoLabel>
    </h2>
    <p className="mb-2 text-xs text-muted">
      These have no place in ATT&amp;CK {MITRE_VERSION}: MITRE retired them, or they are newer.
    </p>
    <ul className="flex flex-wrap gap-1.5">{children}</ul>
  </section>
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
