import React from 'react';
import { Lock } from 'lucide-react';
import { MonoLabel } from '@/components/ui/Panel.tsx';

// Plain text rather than greyed-out inputs, so it stays readable.
export const LockedFields: React.FC<{
  reason: string;
  fields: readonly { label: string; value: string }[];
}> = ({ reason, fields }) => (
  <section
    aria-label="Locked fields"
    className="space-y-3 rounded border border-line bg-canvas/40 p-3"
  >
    <p className="flex items-start gap-2 text-xs text-muted">
      <Lock className="mt-0.5 size-3.5 shrink-0" />
      {reason}
    </p>
    <dl className="space-y-2">
      {fields.map(({ label, value }) => (
        <div key={label} className="grid grid-cols-[7rem_1fr] gap-3">
          <dt>
            <MonoLabel>{label}</MonoLabel>
          </dt>
          <dd className="min-w-0 break-words text-sm text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  </section>
);
