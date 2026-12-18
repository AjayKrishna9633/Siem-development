import React from 'react';
import { cn } from '@/lib/cn.ts';
import { RESULT_LABEL, policyCount } from '../utils/sca.ts';
import type { IScaPolicy, ScaResult } from '../types/sca.types.ts';

const OPTIONS: (ScaResult | null)[] = [null, 'failed', 'passed', 'not_applicable'];

// All / Failed / Passed / N/A, each with the count the policy reports.
export const ScaResultFilter: React.FC<{
  policy: IScaPolicy;
  value: ScaResult | null;
  onChange: (value: ScaResult | null) => void;
}> = ({ policy, value, onChange }) => (
  <div role="group" aria-label="Filter by result" className="inline-flex gap-1">
    {OPTIONS.map((option) => (
      <button
        key={option ?? 'all'}
        type="button"
        aria-pressed={option === value}
        onClick={() => onChange(option)}
        className={cn(
          'h-7 rounded border px-2.5 font-mono text-[11px] uppercase transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
          option === value
            ? 'border-accent/50 bg-line-strong text-ink'
            : 'border-control bg-canvas text-muted hover:text-ink',
        )}
      >
        {option ? RESULT_LABEL[option] : 'All'}{' '}
        <span className="text-subtle">{policyCount(policy, option)}</span>
      </button>
    ))}
  </div>
);
