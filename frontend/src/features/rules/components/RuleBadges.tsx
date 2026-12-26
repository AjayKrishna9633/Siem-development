import React from 'react';
import { StatusBadge, Tag } from '@/components/ui/Badge.tsx';
import type { IRule } from '../types/rule.types.ts';

export const RuleKindBadges: React.FC<{ rule: IRule }> = ({ rule }) => (
  <>
    {rule.builtin && <Tag>Built-in</Tag>}
    {rule.source === 'audit' && <Tag>Audit log</Tag>}
  </>
);

export const FailingBadge: React.FC = () => (
  <StatusBadge tone="danger" dot>
    Failing
  </StatusBadge>
);

export const RuleStateBadge: React.FC<{ rule: IRule }> = ({ rule }) => {
  if (rule.archivedAt) return <StatusBadge tone="neutral">Archived</StatusBadge>;
  return rule.enabled ? (
    <StatusBadge tone="success">On</StatusBadge>
  ) : (
    <StatusBadge tone="neutral">Off</StatusBadge>
  );
};
