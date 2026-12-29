import React from 'react';
import { Link } from 'react-router';
import { MonoLabel, Panel } from '../ui/Panel.tsx';
import { cn } from '@/lib/cn.ts';

export interface IStat {
  label: string;
  value: number | string;
  // Makes the value a link.
  to?: string;
  // A second, smaller line.
  note?: string;
}

export const StatTiles: React.FC<{
  stats: IStat[];
  loading: boolean;
  // Three tiles to a row unless the caller sets its own columns ("sm:grid-cols-4").
  className?: string;
}> = ({ stats, loading, className }) => (
  <div className={cn('grid gap-4 sm:grid-cols-3', className)}>
    {stats.map((k) => (
      <Panel key={k.label} className="bg-raised/50 p-4">
        <MonoLabel>{k.label}</MonoLabel>
        <p className="mt-2 text-2xl text-ink">
          {loading ? (
            '—'
          ) : k.to ? (
            <Link
              to={k.to}
              aria-label={`${k.label}: ${k.value}`}
              className="hover:text-accent hover:underline"
            >
              {k.value}
            </Link>
          ) : (
            k.value
          )}
        </p>
        {!loading && k.note && <p className="mt-1 text-xs text-muted">{k.note}</p>}
      </Panel>
    ))}
  </div>
);
