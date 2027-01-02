import React, { useState } from 'react';
import { toast } from 'sonner';
import { StatusBadge } from '@/components/ui/Badge.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Drawer } from '@/components/ui/Drawer.tsx';
import { Segmented } from '@/components/ui/Form.tsx';
import { RelativeTime } from '@/components/common/RelativeTime.tsx';
import { can, useAuthStore } from '@/features/auth';
import { conditionText } from '@/features/rules';
import { useRemote } from '@/hooks/useRemote.ts';
import { apiErrorMessage } from '@/lib/errors.ts';
import { savedHuntsService } from '../api/savedHuntsApi.ts';
import { SAVED_RANGE_LABELS } from '../constants/savedHunts.ts';
import type { ISavedHunt } from '../types/hunt.types.ts';
import { huntOfSaved } from '../utils/hunt.ts';
import { SavedHuntDialog } from './SavedHuntDialog.tsx';

const TABS = ['mine', 'team'] as const;
type Tab = (typeof TABS)[number];

const EMPTY: Readonly<Record<Tab, string>> = {
  mine: 'No saved hunts yet. Search for something, then choose Save hunt above the results.',
  team: 'Nobody has shared a hunt yet.',
};

interface ISavedHuntsDrawerProps {
  onOpen: (hunt: ISavedHunt) => void;
  onClose: () => void;
}

export const SavedHuntsDrawer: React.FC<ISavedHuntsDrawerProps> = ({ onOpen, onClose }) => {
  const user = useAuthStore((s) => s.user);
  const { data, loading, error, reload } = useRemote(
    savedHuntsService.list,
    'Failed to load the saved hunts.',
  );
  const [tab, setTab] = useState<Tab>('mine');
  const [editing, setEditing] = useState<ISavedHunt | null>(null);
  const [asking, setAsking] = useState<{ action: 'delete' | 'unshare'; hunt: ISavedHunt } | null>(
    null,
  );
  const [failure, setFailure] = useState<string | null>(null);

  const hunts = (data ?? []).filter((h) => (tab === 'mine' ? h.owner.id === user?.id : h.shared));

  const confirm = async () => {
    if (!asking) return;
    try {
      await savedHuntsService[asking.action](asking.hunt.id);
      toast.success(asking.action === 'delete' ? 'Hunt deleted.' : 'Hunt no longer shared.');
    } catch (err: unknown) {
      setFailure(apiErrorMessage(err, 'The change could not be saved.'));
    } finally {
      setAsking(null);
      // After a failure too: someone may have changed it first.
      reload();
    }
  };
  const ask = (action: 'delete' | 'unshare', hunt: ISavedHunt) => {
    setFailure(null);
    setAsking({ action, hunt });
  };

  return (
    <>
      <Drawer
        label="Saved hunts"
        title="Saved hunts"
        description="Opening one searches the newest events."
        onClose={onClose}
      >
        <div className="space-y-4">
          <Segmented options={TABS} value={tab} onChange={setTab} />
          {failure && (
            <p role="alert" className="text-sm text-high">
              {failure}
            </p>
          )}
          {error ? (
            <div role="alert" className="flex flex-col items-start gap-3">
              <p className="text-sm text-high">{error}</p>
              <Button size="sm" variant="outline" onClick={reload} disabled={loading}>
                Try again
              </Button>
            </div>
          ) : !data ? (
            <p className="font-mono text-xs text-muted">Loading saved hunts…</p>
          ) : hunts.length === 0 ? (
            <p className="text-sm text-muted">{EMPTY[tab]}</p>
          ) : (
            <ul aria-label="Saved hunts" className="space-y-3">
              {hunts.map((hunt) => (
                <SavedHuntItem
                  key={hunt.id}
                  hunt={hunt}
                  isMine={hunt.owner.id === user?.id}
                  canUnshare={can(user, 'rules.edit')}
                  onOpen={() => onOpen(hunt)}
                  onEdit={() => {
                    setFailure(null);
                    setEditing(hunt);
                  }}
                  onDelete={() => ask('delete', hunt)}
                  onUnshare={() => ask('unshare', hunt)}
                />
              ))}
            </ul>
          )}
        </div>
      </Drawer>
      {editing && (
        <SavedHuntDialog
          hunt={huntOfSaved(editing)}
          saved={editing}
          onSaved={reload}
          onClose={() => setEditing(null)}
        />
      )}
      {asking?.action === 'delete' && (
        <ConfirmDialog
          title={`Delete ${asking.hunt.name}?`}
          confirmLabel="Delete"
          onConfirm={confirm}
          onCancel={() => setAsking(null)}
        >
          <p>This can&apos;t be undone.{asking.hunt.shared && ' The team loses it too.'}</p>
        </ConfirmDialog>
      )}
      {asking?.action === 'unshare' && (
        <ConfirmDialog
          title={`Stop sharing ${asking.hunt.name}?`}
          confirmLabel="Stop sharing"
          onConfirm={confirm}
          onCancel={() => setAsking(null)}
        >
          <p>
            It leaves the team&apos;s list. {asking.hunt.owner.name} keeps it, and can share it
            again.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
};

interface ISavedHuntItemProps {
  hunt: ISavedHunt;
  isMine: boolean;
  canUnshare: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onUnshare: () => void;
}

const SavedHuntItem: React.FC<ISavedHuntItemProps> = ({
  hunt,
  isMine,
  canUnshare,
  onOpen,
  onEdit,
  onDelete,
  onUnshare,
}) => (
  <li aria-label={hunt.name} className="space-y-2 rounded border border-line bg-raised/30 p-3">
    <div className="flex items-start justify-between gap-3">
      <button
        type="button"
        onClick={onOpen}
        className="min-w-0 break-words text-left text-sm font-medium text-accent hover:underline"
      >
        {hunt.name}
      </button>
      {isMine && hunt.shared && <StatusBadge tone="neutral">Shared</StatusBadge>}
    </div>
    <p className="line-clamp-3 break-words text-xs text-muted">
      {hunt.conditions.map((c) => conditionText('events', c)).join('; ')}
      {hunt.q && `; text “${hunt.q}”`}
    </p>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-subtle">
        {SAVED_RANGE_LABELS[hunt.range]} · {isMine ? 'You' : hunt.owner.name} ·{' '}
        <RelativeTime value={hunt.updatedAt} />
      </p>
      <div className="flex gap-2">
        {isMine ? (
          <>
            <Button size="sm" variant="outline" onClick={onEdit}>
              Rename or share
            </Button>
            <Button size="sm" variant="danger" onClick={onDelete}>
              Delete
            </Button>
          </>
        ) : (
          canUnshare && (
            <Button size="sm" variant="outline" onClick={onUnshare}>
              Stop sharing
            </Button>
          )
        )}
      </div>
    </div>
  </li>
);
