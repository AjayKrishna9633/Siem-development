import React from 'react';
import { FlaskConical } from 'lucide-react';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { GROUP_LABELS } from '../constants/ruleFields.ts';
import type { RulePreviewState } from '../hooks/useRulePreview.ts';
import type { IRulePreview, RuleGroupBy, RuleSource } from '../types/rule.types.ts';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const count = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

interface IRulePreviewProps {
  source: RuleSource;
  groupBy: RuleGroupBy;
  state: RulePreviewState | null;
  // Why testing isn't possible, if it isn't.
  blocked: string | null;
  disabled: boolean;
  onRun: () => void;
}

export const RulePreview: React.FC<IRulePreviewProps> = ({
  source,
  groupBy,
  state,
  blocked,
  disabled,
  onRun,
}) => {
  const loading = state?.status === 'loading';
  return (
    <section aria-label="Test this rule" className="space-y-3 border-t border-line pt-4">
      <div className="space-y-1.5">
        <Button
          size="sm"
          variant="outline"
          icon={<FlaskConical className="size-3.5" />}
          disabled={disabled || loading || !!blocked}
          onClick={onRun}
        >
          {loading ? 'Testing…' : 'Test on last 7 days'}
        </Button>
        <p className="text-xs text-subtle">
          {blocked ?? 'Shows what this rule would have raised. Nothing is saved.'}
        </p>
      </div>
      <div role="status">
        {loading && <p className="font-mono text-xs text-muted">Testing on the last 7 days…</p>}
        {state?.status === 'done' && (
          <Result preview={state.preview} source={source} groupBy={groupBy} />
        )}
      </div>
      {state?.status === 'failed' && (
        <p
          role="alert"
          className="rounded border border-high/40 bg-high/10 px-3 py-2 text-sm text-high"
        >
          {state.message}
        </p>
      )}
    </section>
  );
};

const Result: React.FC<{ preview: IRulePreview; source: RuleSource; groupBy: RuleGroupBy }> = ({
  preview: { alertCount, eventCount, partial, period, samples },
  source,
  groupBy,
}) => {
  const rows = source === 'events' ? 'events' : 'audit log entries';
  const row = source === 'events' ? 'event' : 'audit log entry';
  const isShort = !partial && Date.parse(period.to) - Date.parse(period.from) < WEEK_MS - 60_000;
  return (
    <div className="space-y-3 rounded border border-line bg-canvas/40 p-3">
      <p className="text-sm font-medium text-ink">
        {alertCount === 0
          ? 'This rule would have raised no alerts.'
          : `This rule would have raised about ${count(alertCount, 'alert')}.`}
      </p>
      <div className="space-y-1 text-xs text-muted">
        <p>
          {partial && 'More than '}
          {count(eventCount, `matching ${row}`, `matching ${rows}`)}
          {alertCount === 0 && eventCount > 0 && ', but never enough of them close together'}.
        </p>
        <p>
          From <LocalTime value={period.from} /> to <LocalTime value={period.to} />.
        </p>
        {partial && (
          <p className="text-high">
            Only the newest {eventCount.toLocaleString()} were checked, so the real number can be
            higher. Narrower conditions give a full answer.
          </p>
        )}
        {isShort && <p>SIEMple has fewer than 7 days of {rows} stored.</p>}
        {eventCount === 0 && groupBy !== 'agent_id' && (
          <p>
            {source === 'events' ? 'Events' : 'Entries'} without a {GROUP_LABELS[groupBy]} are not
            counted, because the rule groups by it.
          </p>
        )}
      </div>
      {samples.length > 0 && (
        <div className="space-y-1.5">
          <MonoLabel>
            {alertCount > samples.length ? `Latest ${samples.length} alerts` : 'Alerts'}
          </MonoLabel>
          <ul className="divide-y divide-line border-y border-line">
            {samples.map((alert) => (
              <li key={`${alert.groupKey} ${alert.firstSeen}`} className="space-y-0.5 py-2">
                <div className="flex items-baseline justify-between gap-3 text-sm text-ink">
                  <span className="min-w-0 break-all">{alert.groupKey}</span>
                  <span className="shrink-0 text-xs text-muted">
                    {count(alert.eventCount, row, rows)}
                  </span>
                </div>
                <p className="text-xs text-muted">
                  <LocalTime value={alert.firstSeen} />
                  {alert.lastSeen !== alert.firstSeen && (
                    <>
                      {' to '}
                      <LocalTime value={alert.lastSeen} />
                    </>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-subtle">
        An estimate: live rules read events in small batches, and alerts closed in between take no
        more events.
      </p>
    </div>
  );
};
