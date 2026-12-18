import React from 'react';
import { Meter } from '@/components/ui/Misc.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { StatTiles } from '@/components/common/StatTiles.tsx';
import { RelativeTime } from '@/components/common/RelativeTime.tsx';
import { SCORE_COLOR, SCORE_TEXT, scoreBand } from '../utils/sca.ts';
import type { IScaPolicy } from '../types/sca.types.ts';

// The policy the agent was assessed against: its score, the counts and when it was last scanned.
export const ScaPolicyCard: React.FC<{ policy: IScaPolicy }> = ({ policy }) => {
  const band = scoreBand(policy.score);
  const assessed = policy.passed + policy.failed;
  return (
    <div className="space-y-4 border-b border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-3xl">
          <h3 className="text-base font-semibold text-ink">{policy.name}</h3>
          {policy.description && (
            <p className="mt-1 line-clamp-2 text-sm text-muted" title={policy.description}>
              {policy.description}
            </p>
          )}
          <p className="mt-2 text-xs text-muted">
            Last scan:{' '}
            {policy.lastScanAt ? (
              <RelativeTime value={policy.lastScanAt} className="text-ink" />
            ) : (
              <span className="text-ink">unknown</span>
            )}
            {policy.references && (
              <>
                {' · '}
                {/^https?:\/\//.test(policy.references) ? (
                  <a
                    href={policy.references}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-accent hover:underline"
                  >
                    Benchmark
                  </a>
                ) : (
                  <span>{policy.references}</span>
                )}
              </>
            )}
          </p>
        </div>
        <div className="w-44 shrink-0" role="group" aria-label="Score">
          <MonoLabel>Score</MonoLabel>
          <p className={`text-4xl font-semibold ${SCORE_TEXT[band]}`}>
            {policy.score}
            <span className="text-lg text-muted">%</span>
          </p>
          <Meter value={policy.score} max={100} color={SCORE_COLOR[band]} className="mt-2" />
        </div>
      </div>

      <StatTiles
        loading={false}
        className="sm:grid-cols-4"
        stats={[
          { label: 'Passed', value: policy.passed },
          { label: 'Failed', value: policy.failed },
          { label: 'N/A', value: policy.notApplicable },
          { label: 'Total', value: policy.total },
        ]}
      />
      <p className="text-xs text-muted">
        Score is passed ÷ (passed + failed) = {policy.passed} ÷ {assessed}. N/A checks don't count.
      </p>
    </div>
  );
};
