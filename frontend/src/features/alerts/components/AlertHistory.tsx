import React, { useCallback } from 'react';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { useRemote } from '@/hooks/useRemote.ts';
import { alertsService } from '../api/alertsApi.ts';
import { describeHistory } from '../utils/history.ts';

// Every change adds an entry, so it's fetched again after each one.
export const AlertHistory: React.FC<{ alertId: string; version: number; notes: number }> = ({
  alertId,
  version,
  notes,
}) => {
  const fetchHistory = useCallback(
    () => alertsService.history(alertId),
    // Refetched when the alert or its notes change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [alertId, version, notes],
  );
  const { data, loading, error } = useRemote(fetchHistory, 'Failed to load the history.');

  if (error) return <p className="text-sm text-high">{error}</p>;
  if (!data) return <p className="font-mono text-xs text-muted">{loading ? 'Loading…' : ''}</p>;
  if (data.length === 0) return <p className="text-sm text-muted">Nobody has changed it yet.</p>;

  return (
    <ol className="space-y-2">
      {data.map((entry) => (
        <li key={entry.id} className="flex items-start justify-between gap-3 text-sm">
          <span className="text-ink">
            {describeHistory(entry)}
            <span className="text-muted"> · {entry.actorUsername ?? 'system'}</span>
          </span>
          <LocalTime
            value={entry.occurredAt}
            className="shrink-0 font-mono text-[11px] text-muted"
          />
        </li>
      ))}
    </ol>
  );
};
