import React from 'react';
import { X } from 'lucide-react';
import { useRule } from '@/features/rules';

// The list doesn't need the rule's name, so without it the filter still works and can be removed.
export const RuleChip: React.FC<{ ruleId: string; onRemove: () => void }> = ({
  ruleId,
  onRemove,
}) => {
  const { rule } = useRule(ruleId);
  const name = rule?.name ?? 'Detection rule';
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={`Remove rule filter: ${name}`}
      title={name}
      className="inline-flex h-8 max-w-full items-center gap-2 rounded border border-accent/50 bg-accent/10 px-2.5 text-xs text-ink hover:bg-accent/20 sm:max-w-xs"
    >
      <span className="truncate">{name}</span>
      <X className="size-3.5 shrink-0 text-muted" />
    </button>
  );
};
