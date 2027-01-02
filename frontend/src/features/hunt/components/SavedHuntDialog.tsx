import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button.tsx';
import { Field, Input, Select, Toggle } from '@/components/ui/Form.tsx';
import { Modal } from '@/components/ui/Modal.tsx';
import { useAuthStore } from '@/features/auth';
import { fieldErrorsFrom } from '@/features/rules';
import { apiErrorCode, apiErrorMessage } from '@/lib/errors.ts';
import { savedHuntsService } from '../api/savedHuntsApi.ts';
import { MAX_NAME_LENGTH, SAVED_RANGE_LABELS } from '../constants/savedHunts.ts';
import type { IHunt, ISavedHunt, ISavedHuntContents, SavedHuntRange } from '../types/hunt.types.ts';
import { DEFAULT_RANGE } from '../utils/hunt.ts';

interface ISavedHuntDialogProps {
  // What is saved: the hunt that was searched, or the contents of `saved`.
  hunt: IHunt;
  // Set to rename or share one that exists.
  saved?: ISavedHunt;
  onSaved?: () => void;
  onClose: () => void;
}

const sharingChange = (before: boolean, after: boolean): string => {
  if (before === after) return '';
  return after ? ' It will be shared with the team.' : ' It will no longer be shared.';
};

export const SavedHuntDialog: React.FC<ISavedHuntDialogProps> = ({
  hunt,
  saved,
  onSaved,
  onClose,
}) => {
  const userId = useAuthStore((s) => s.user?.id);
  const [name, setName] = useState(saved?.name ?? '');
  const [shared, setShared] = useState(saved?.shared ?? false);
  const [range, setRange] = useState(
    (hunt.range === 'custom' ? DEFAULT_RANGE : hunt.range) as SavedHuntRange,
  );
  const [nameError, setNameError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Their own hunt that has this name already.
  const [taken, setTaken] = useState<ISavedHunt | null>(null);
  const [busy, setBusy] = useState(false);

  const clear = () => {
    setNameError(null);
    setMessage(null);
    setTaken(null);
  };

  const failed = async (err: unknown) => {
    const isTaken = apiErrorCode(err) === 'SAVED_HUNT_NAME_TAKEN';
    if (isTaken && !saved) {
      const mine = await savedHuntsService
        .list()
        .then((hunts) => hunts.find((h) => h.owner.id === userId && h.name === name.trim()))
        .catch(() => undefined);
      if (mine) {
        setTaken(mine);
        return;
      }
    }
    const reason = apiErrorMessage(err, 'The hunt could not be saved.');
    if (isTaken || fieldErrorsFrom(err)['name']) setNameError(reason);
    else setMessage(reason);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setNameError('Enter a name');
      return;
    }
    const contents: ISavedHuntContents = {
      name: name.trim(),
      conditions: hunt.conditions,
      q: hunt.q ?? null,
      range,
      shared,
    };
    const replaces = saved ?? taken;
    setBusy(true);
    clear();
    try {
      if (replaces) await savedHuntsService.update(replaces.id, contents);
      else await savedHuntsService.create(contents);
      toast.success('Hunt saved.');
      onSaved?.();
      onClose();
    } catch (err: unknown) {
      await failed(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      size="sm"
      title={saved ? 'Rename or share' : 'Save hunt'}
      description={
        saved ? undefined : 'Keeps the conditions, text and time range. Results are not saved.'
      }
      onClose={busy ? () => undefined : onClose}
    >
      <form onSubmit={(e) => void save(e)} noValidate className="space-y-4">
        <Field label="Name" required error={nameError}>
          <Input
            autoFocus
            value={name}
            maxLength={MAX_NAME_LENGTH}
            invalid={!!nameError}
            autoComplete="off"
            onChange={(e) => {
              setName(e.target.value);
              clear();
            }}
          />
        </Field>
        {hunt.range === 'custom' && (
          <Field
            label="Time range"
            hint="Fixed dates can't be saved: after a while they find nothing."
          >
            <Select value={range} onChange={(e) => setRange(e.target.value as SavedHuntRange)}>
              {Object.entries(SAVED_RANGE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Toggle
          checked={shared}
          onChange={setShared}
          aria-label="Share with the team"
          label={
            <span className="text-sm text-ink">
              Share with the team
              <span className="block text-xs text-subtle">
                {shared
                  ? 'Everyone can open it. Only you can change it.'
                  : 'Hidden from everyone else. The audit log still records it, and administrators can read that.'}
              </span>
            </span>
          }
        />
        {taken && (
          <p
            role="alert"
            className="rounded border border-medium/40 bg-medium/10 px-3 py-2 text-sm text-ink"
          >
            You already have a hunt with this name. Replace it with this one?
            {sharingChange(taken.shared, shared)}
          </p>
        )}
        {message && (
          <p role="alert" className="text-sm text-high">
            {message}
          </p>
        )}
        <div className="flex justify-end gap-3 border-t border-line pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving…' : taken ? 'Replace' : 'Save'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
