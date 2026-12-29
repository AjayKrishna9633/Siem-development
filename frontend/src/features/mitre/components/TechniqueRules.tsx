import React from 'react';
import { Link } from 'react-router';
import { StatusBadge } from '@/components/ui/Badge.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import type { IRuleCoverage } from '../types/mitre.types.ts';
import { COVERAGE_LABELS, coverageState } from '../utils/coverage.ts';

const ruleCount = (count: number, verb: string): string =>
  `${count} Wazuh rule${count === 1 ? ` ${verb}s` : `s ${verb}`}`;

const wazuhText = (
  { alertLevel, wazuhAvailable }: IRuleCoverage,
  counts: { alerting: number; eventsOnly: number } | null | undefined,
): string => {
  if (!wazuhAvailable) return "Wazuh's rules couldn't be read.";
  const { alerting, eventsOnly } = counts ?? { alerting: 0, eventsOnly: 0 };
  const parts = [
    alerting > 0 && `${ruleCount(alerting, 'raise')} alerts (level ${alertLevel} or higher).`,
    eventsOnly > 0 && `${ruleCount(eventsOnly, 'record')} events only.`,
  ].filter(Boolean);
  return parts.join(' ') || 'No Wazuh rule.';
};

interface ITechniqueRulesProps {
  id: string;
  coverage: IRuleCoverage | null;
  error: string | null;
}

export const TechniqueRules: React.FC<ITechniqueRulesProps> = ({ id, coverage, error }) => {
  const technique = coverage?.techniques.find((t) => t.id === id);
  const state = coverage && coverageState(coverage, id);
  return (
    <section aria-labelledby="technique-rules">
      <h3 id="technique-rules" className="flex items-center gap-2">
        <MonoLabel>Rules</MonoLabel>
        {!error && state && (
          <StatusBadge tone={state === 'alerts' ? 'accent' : 'neutral'}>
            {COVERAGE_LABELS[state]}
          </StatusBadge>
        )}
      </h3>
      {error || !coverage ? (
        <p className="mt-2 text-sm text-muted">{error ?? 'Loading…'}</p>
      ) : (
        <>
          {technique && technique.rules.length > 0 && (
            <ul className="mt-2 divide-y divide-line rounded border border-line">
              {technique.rules.map((rule) => (
                <li key={rule.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <Link
                    to={`/rules?rule=${rule.id}`}
                    className="min-w-0 break-words text-sm text-accent hover:underline"
                  >
                    {rule.name}
                  </Link>
                  <StatusBadge tone={rule.enabled ? 'success' : 'neutral'}>
                    {rule.enabled ? 'On' : 'Off'}
                  </StatusBadge>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-sm text-ink">{wazuhText(coverage, technique?.wazuh)}</p>
          <p className="mt-1 text-xs text-muted">
            A rule only works if the logs it needs reach SIEMple.
          </p>
        </>
      )}
    </section>
  );
};
