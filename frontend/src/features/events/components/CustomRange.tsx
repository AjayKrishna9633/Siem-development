import React from 'react';
import { Input } from '@/components/ui/Form.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { cn } from '@/lib/cn.ts';
import { isoToLocalInput, localInputToIso } from '@/utils/localDateInput.ts';
import { MAX_RANGE_DAYS } from '../utils/filters.ts';

interface ICustomRangeProps {
  from?: string;
  to?: string;
  error: string | null;
  onChange: (patch: { from?: string } | { to?: string }) => void;
  className?: string;
}

// The two times of a "custom" range.
export const CustomRange: React.FC<ICustomRangeProps> = ({
  from,
  to,
  error,
  onChange,
  className,
}) => (
  <div className={cn('flex flex-wrap items-start gap-3', className)}>
    <label className="flex items-center gap-2">
      <MonoLabel>From:</MonoLabel>
      <Input
        type="datetime-local"
        aria-label="From"
        value={isoToLocalInput(from)}
        invalid={!!error}
        onChange={(e) => onChange({ from: localInputToIso(e.target.value) })}
        className="h-8 w-52 text-xs"
      />
    </label>
    <label className="flex items-center gap-2">
      <MonoLabel>To:</MonoLabel>
      <Input
        type="datetime-local"
        aria-label="To"
        value={isoToLocalInput(to)}
        invalid={!!error}
        onChange={(e) => onChange({ to: localInputToIso(e.target.value) })}
        className="h-8 w-52 text-xs"
      />
    </label>
    {error ? (
      <p role="alert" className="self-center text-xs text-high">
        {error}
      </p>
    ) : (
      <p className="self-center text-xs text-subtle">
        Up to {MAX_RANGE_DAYS} days. Leave “To” empty for now.
      </p>
    )}
  </div>
);
