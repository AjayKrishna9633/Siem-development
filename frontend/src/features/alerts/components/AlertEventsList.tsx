import React, { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/Button.tsx';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { apiErrorMessage } from '@/lib/errors.ts';
import { alertsService } from '../api/alertsApi.ts';
import type { IAlertEventLink, IAlertEventPage } from '../types/alert.types.ts';

// The first page comes with the alert; more load on request.
export const AlertEventsList: React.FC<{ alertId: string; first: IAlertEventPage }> = ({
  alertId,
  first,
}) => {
  const [items, setItems] = useState<IAlertEventLink[]>(first.items);
  const [cursor, setCursor] = useState(first.nextCursor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const more = async () => {
    if (!cursor) return;
    setBusy(true);
    setError(null);
    try {
      const page = await alertsService.events(alertId, cursor);
      setItems((prev) => [...prev, ...page.items]);
      setCursor(page.nextCursor);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load more events.'));
    } finally {
      setBusy(false);
    }
  };

  if (items.length === 0) return <p className="text-sm text-muted">No linked events.</p>;

  return (
    <div className="space-y-2">
      <ul className="divide-y divide-line rounded border border-line">
        {items.map((link) => (
          <li key={link.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <div className="min-w-0">
              {link.event ? (
                <Link
                  to={`/events?event=${link.id}`}
                  className="block truncate text-sm text-ink hover:text-accent hover:underline"
                >
                  {link.event.srcUser || link.event.srcIp
                    ? [link.event.srcUser, link.event.srcIp].filter(Boolean).join(' from ')
                    : (link.event.rule.description ?? `Event ${link.id}`)}
                </Link>
              ) : (
                <span className="text-sm text-muted" title="Older than the event retention period">
                  Expired event {link.id}
                </span>
              )}
            </div>
            <LocalTime value={link.time} className="shrink-0 font-mono text-[11px] text-muted" />
          </li>
        ))}
      </ul>
      {cursor && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={more}>
          {busy ? 'Loading…' : 'Load more events'}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-xs text-high">
          {error}
        </p>
      )}
    </div>
  );
};
