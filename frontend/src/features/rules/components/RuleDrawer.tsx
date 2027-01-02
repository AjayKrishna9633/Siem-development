import React, { Suspense, lazy, useState } from 'react';
import { Archive, Pencil, Power } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Drawer } from '@/components/ui/Drawer.tsx';
import { can, useAuthStore } from '@/features/auth';
import type { IRuleActions } from '../hooks/useRuleActions.ts';
import type { IRule } from '../types/rule.types.ts';
import { ruleAccess } from '../utils/access.ts';
import type { IRuleStart } from '../utils/links.ts';
import { RuleDetails } from './RuleDetails.tsx';
import { DiscardDialog } from './RuleDialogs.tsx';

// Loaded on first use: it carries the whole MITRE technique list.
const RuleForm = lazy(() => import('./RuleForm.tsx').then((m) => ({ default: m.RuleForm })));

interface IRuleDrawerProps {
  isNew: boolean;
  // What a new rule is filled in with, when it is made from a hunt.
  start: IRuleStart | null;
  rule: IRule | null;
  loading: boolean;
  error: string | null;
  actions: IRuleActions;
  onSaved: (rule: IRule) => void;
  onClose: () => void;
}

const Note: React.FC<{ children: React.ReactNode; isError?: boolean }> = ({
  children,
  isError,
}) => (
  <p
    className={isError ? 'text-sm text-high' : 'font-mono text-xs text-muted'}
    role={isError ? 'alert' : undefined}
  >
    {children}
  </p>
);

export const RuleDrawer: React.FC<IRuleDrawerProps> = ({
  isNew,
  start,
  rule,
  loading,
  error,
  actions,
  onSaved,
  onClose,
}) => {
  const user = useAuthStore((s) => s.user);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  // What to do once the person agrees to lose their changes.
  const [discard, setDiscard] = useState<'close' | 'view' | null>(null);

  const showForm = isNew || (editing && rule !== null);
  const leave = (to: 'close' | 'view') => {
    setDirty(false);
    setDiscard(null);
    if (to === 'close' || isNew) onClose();
    else setEditing(false);
  };
  const request = (to: 'close' | 'view') => (showForm && dirty ? setDiscard(to) : leave(to));

  const title = isNew
    ? 'New detection rule'
    : showForm
      ? `Edit ${rule?.name ?? ''}`
      : (rule?.name ?? 'Detection rule');

  return (
    <>
      <Drawer label="Detection rule" title={title} onClose={() => request('close')}>
        {showForm ? (
          <Suspense fallback={<Note>Loading form…</Note>}>
            <RuleForm
              // A newer version starts the form again.
              key={rule?.version ?? 'new'}
              rule={isNew ? null : rule}
              start={start}
              onSaved={(saved) => {
                setDirty(false);
                setEditing(false);
                onSaved(saved);
              }}
              onLoadNewest={(newest) => {
                setDirty(false);
                if (newest.archivedAt) setEditing(false);
                onSaved(newest);
              }}
              onCancel={() => request('view')}
              onDirtyChange={setDirty}
            />
          </Suspense>
        ) : rule ? (
          <div className="space-y-6">
            <RuleButtons rule={rule} actions={actions} onEdit={() => setEditing(true)} />
            <RuleDetails rule={rule} canEdit={can(user, 'rules.edit')} />
          </div>
        ) : (
          <Note isError={!!error}>
            {error ?? (loading ? 'Loading rule…' : 'This rule could not be found.')}
          </Note>
        )}
      </Drawer>
      {discard && (
        <DiscardDialog onDiscard={() => leave(discard)} onCancel={() => setDiscard(null)} />
      )}
    </>
  );
};

const RuleButtons: React.FC<{ rule: IRule; actions: IRuleActions; onEdit: () => void }> = ({
  rule,
  actions,
  onEdit,
}) => {
  const user = useAuthStore((s) => s.user);
  const access = ruleAccess(user, rule);
  const busy = actions.busyId === rule.id;
  if (!access.toggle) return actions.error ? <Note isError>{actions.error}</Note> : null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          icon={<Pencil className="size-3.5" />}
          disabled={busy || !!access.blocked}
          onClick={onEdit}
        >
          Edit
        </Button>
        <Button
          size="sm"
          variant="outline"
          icon={<Power className="size-3.5" />}
          disabled={busy}
          onClick={() => actions.start(rule.enabled ? 'disable' : 'enable', rule)}
        >
          {rule.enabled ? 'Turn off' : 'Turn on'}
        </Button>
        {access.archive && (
          <Button
            size="sm"
            variant="danger"
            icon={<Archive className="size-3.5" />}
            disabled={busy || !!access.blocked}
            onClick={() => actions.start('archive', rule)}
          >
            Archive
          </Button>
        )}
      </div>
      {access.blocked && (
        <p className="text-xs text-muted">{access.blocked} You can still turn it on or off.</p>
      )}
      {actions.error && <Note isError>{actions.error}</Note>}
    </div>
  );
};
