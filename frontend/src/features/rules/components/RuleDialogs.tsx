import React from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import type { IRuleActions } from '../hooks/useRuleActions.ts';

export const RuleActionDialog: React.FC<{ actions: IRuleActions }> = ({ actions }) => {
  if (!actions.asking) return null;
  const { action, rule } = actions.asking;
  if (action === 'archive') {
    return (
      <ConfirmDialog
        title={`Archive ${rule.name}?`}
        confirmLabel="Archive permanently"
        onConfirm={actions.confirm}
        onCancel={actions.cancel}
      >
        <p className="font-medium text-ink">This can&apos;t be undone.</p>
        <p>
          The rule stops for good and can&apos;t be edited or turned on again. Its alerts stay, and
          still link to it.
        </p>
        <p>To pause it, turn it off instead.</p>
      </ConfirmDialog>
    );
  }
  return (
    <ConfirmDialog
      title={`Turn off ${rule.name}?`}
      confirmLabel="Turn off"
      onConfirm={actions.confirm}
      onCancel={actions.cancel}
    >
      <p>
        SIEMple stops checking for this until it is turned on again. Events that arrive in the
        meantime won&apos;t raise an alert by themselves.
      </p>
      {rule.failing && (
        <p className="text-high">
          This rule is failing. Turning it off and on again also skips the events it hasn&apos;t
          read yet.
        </p>
      )}
    </ConfirmDialog>
  );
};

export const DiscardDialog: React.FC<{ onDiscard: () => void; onCancel: () => void }> = ({
  onDiscard,
  onCancel,
}) => (
  <ConfirmDialog
    title="Discard your changes?"
    confirmLabel="Discard changes"
    onConfirm={onDiscard}
    onCancel={onCancel}
  >
    <p>What you entered isn&apos;t saved.</p>
  </ConfirmDialog>
);
