import React from 'react';
import { MonoLabel, Panel } from '../ui/Panel.tsx';
import { cn } from '@/lib/cn.ts';

export const StatTiles: React.FC<{
  stats: { label: string; value: number | string }[];
  loading: boolean;
  // Three tiles to a row unless the caller sets its own columns ("sm:grid-cols-4").
  className?: string;
}> = ({ stats, loading, className }) => (
  <div className={cn('grid gap-4 sm:grid-cols-3', className)}>
    {stats.map((k) => (
      <Panel key={k.label} className="bg-raised/50 p-4">
        <MonoLabel>{k.label}</MonoLabel>
        <p className="mt-2 text-2xl text-ink">{loading ? '—' : k.value}</p>
      </Panel>
    ))}
  </div>
);
