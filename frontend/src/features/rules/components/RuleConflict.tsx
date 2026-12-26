import React, { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/Button.tsx';
import type { IRule } from '../types/rule.types.ts';
import { differences } from '../utils/form.ts';

interface IRuleConflictProps {
  // The version the edits started from, and the newest one.
  from: IRule;
  to: IRule;
  onLoad: () => void;
}

// There is no "save anyway": it would undo the other person's change without either noticing.
export const RuleConflict: React.FC<IRuleConflictProps> = ({ from, to, onLoad }) => {
  // It opens above the form while the person is at the Save button below, which is now off.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  // None when it was turned off and on again, or an edit was undone: only the version moved.
  const changes = differences(from, to);
  const load = changes.length > 0 ? 'Load their version' : 'Load the current version';

  return (
    <div
      ref={box}
      tabIndex={-1}
      role="alert"
      className="space-y-3 rounded border border-high/40 bg-high/10 px-3 py-3 text-sm text-ink"
    >
      {to.archivedAt ? (
        <p>This rule was archived and can no longer be changed. Your changes weren&apos;t saved.</p>
      ) : (
        <>
          {changes.length > 0 ? (
            <>
              <p>
                {to.updatedBy?.name ?? 'Someone else'} changed this rule while you had it open. Your
                changes weren&apos;t saved. They changed:
              </p>
              <ul className="space-y-1">
                {changes.map(({ label, from: before, to: after }) => (
                  <li key={label} className="break-words">
                    <span className="text-muted">{label}:</span> {before} → {after}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>
              This rule was changed and changed back while you had it open, so its settings are the
              same as before. Your changes weren&apos;t saved.
            </p>
          )}
          <p className="text-muted">
            What you typed is still below. Copy what you need before loading the rule again.
          </p>
        </>
      )}
      <Button size="sm" variant="outline" onClick={onLoad}>
        {to.archivedAt ? 'Discard mine and show the rule' : `${load} and discard mine`}
      </Button>
    </div>
  );
};
