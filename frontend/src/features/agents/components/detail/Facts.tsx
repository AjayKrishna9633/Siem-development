import React from 'react';
import { cn } from '@/lib/cn.ts';

export interface IFact {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}

// A label/value list, as in a device's properties sheet.
export const Facts: React.FC<{ facts: IFact[]; className?: string }> = ({ facts, className }) => (
  <dl
    className={cn(
      'grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-6 gap-y-2.5 p-4 text-sm',
      className,
    )}
  >
    {facts.map((fact) => (
      <React.Fragment key={fact.label}>
        <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.5px] text-muted">
          {fact.label}
        </dt>
        <dd
          className={cn('min-w-0 break-words text-ink', fact.mono && 'font-mono text-xs leading-5')}
        >
          {fact.value}
        </dd>
      </React.Fragment>
    ))}
  </dl>
);
