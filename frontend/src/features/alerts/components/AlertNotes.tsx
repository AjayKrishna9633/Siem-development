import React, { useState } from 'react';
import { Button } from '@/components/ui/Button.tsx';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { useAuthStore } from '@/features/auth';
import { cn } from '@/lib/cn.ts';
import { alertsService } from '../api/alertsApi.ts';
import type { IAlert, IAlertNote } from '../types/alert.types.ts';
import { changeErrorMessage } from '../utils/errors.ts';
import { canWork, MAX_NOTE_LENGTH } from '../utils/workflow.ts';

export const AlertNotes: React.FC<{
  alert: IAlert;
  notes: IAlertNote[];
  onAdded: () => void;
}> = ({ alert, notes, onAdded }) => {
  const user = useAuthStore((s) => s.user);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mayWrite = canWork(user, alert);
  const text = body.trim();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      await alertsService.addNote(alert.id, text);
      setBody('');
      onAdded();
    } catch (err) {
      setError(changeErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {notes.length === 0 ? (
        <p className="text-sm text-muted">No notes yet.</p>
      ) : (
        <ol className="space-y-3">
          {notes.map((note) => (
            <li key={note.id} className="rounded border border-line bg-raised/40 p-3">
              <p className="mb-1 flex items-center justify-between gap-2 text-xs text-muted">
                <span className="text-ink">{note.author.name}</span>
                <LocalTime value={note.createdAt} />
              </p>
              <p className="whitespace-pre-wrap break-words text-sm text-ink">{note.body}</p>
            </li>
          ))}
        </ol>
      )}

      {mayWrite && (
        <form onSubmit={submit} className="space-y-2">
          <textarea
            aria-label="New note"
            value={body}
            maxLength={MAX_NOTE_LENGTH}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            placeholder="What did you check or find? Notes can't be edited later."
            className={cn(
              'w-full rounded border border-line-strong bg-canvas px-3 py-2 text-sm text-ink placeholder:text-subtle',
              'focus:border-accent/70 focus:outline-none focus:ring-1 focus:ring-accent/40',
            )}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-subtle">
              {body.length}/{MAX_NOTE_LENGTH}
            </span>
            <Button type="submit" size="sm" variant="primary" disabled={busy || !text}>
              Add note
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-xs text-high">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
};
