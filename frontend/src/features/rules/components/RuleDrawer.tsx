import React from 'react';
import { Drawer } from '@/components/ui/Drawer.tsx';
import { can, useAuthStore } from '@/features/auth';
import type { IRule } from '../types/rule.types.ts';
import { RuleDetails } from './RuleDetails.tsx';

interface IRuleDrawerProps {
  rule: IRule | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}

export const RuleDrawer: React.FC<IRuleDrawerProps> = ({ rule, loading, error, onClose }) => {
  const user = useAuthStore((s) => s.user);
  return (
    <Drawer label="Detection rule" title={rule?.name ?? 'Detection rule'} onClose={onClose}>
      {rule ? (
        <RuleDetails rule={rule} canEdit={can(user, 'rules.edit')} />
      ) : (
        <p
          className={error ? 'text-sm text-high' : 'font-mono text-xs text-muted'}
          role={error ? 'alert' : undefined}
        >
          {error ?? (loading ? 'Loading rule…' : 'This rule could not be found.')}
        </p>
      )}
    </Drawer>
  );
};
