import React, { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { StatTiles } from '@/components/common/StatTiles.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Panel } from '@/components/ui/Panel.tsx';
import { useAgentOptions } from '@/features/agents';
import { CoverageMatrix } from '../components/CoverageMatrix.tsx';
import { MatrixFilters } from '../components/MatrixFilters.tsx';
import { MatrixSkeleton } from '../components/MatrixLayout.tsx';
import { MitreMatrix } from '../components/MitreMatrix.tsx';
import { TechniqueDrawer } from '../components/TechniqueDrawer.tsx';
import { MITRE_VERSION } from '../constants/mitreTactics.ts';
import { useRuleCoverage } from '../hooks/useRuleCoverage.ts';
import { useTechniqueCounts } from '../hooks/useTechniqueCounts.ts';
import type { IRuleCoverage, ITechniqueCounts } from '../types/mitre.types.ts';
import { buildCoverage } from '../utils/coverage.ts';
import {
  DEFAULT_FILTERS,
  filtersKey,
  stateFromParams,
  stateToParams,
  type IMatrixState,
} from '../utils/filters.ts';
import { buildMatrix, MAIN_TECHNIQUE_IDS } from '../utils/matrix.ts';

const DESCRIPTIONS = {
  alerts: 'Alerts by attack technique. An empty place means no alerts, not that you are protected.',
  rules:
    "Techniques that SIEMple's and Wazuh's rules look for. A rule only works if the logs it needs reach SIEMple.",
};

const alertTiles = (counts: ITechniqueCounts | null, seen: number) => [
  { label: 'Alerts', value: counts?.total ?? 0 },
  { label: 'With a technique', value: (counts?.total ?? 0) - (counts?.untagged ?? 0) },
  { label: 'No technique', value: counts?.untagged ?? 0 },
  { label: 'Techniques seen', value: `${seen} of ${MAIN_TECHNIQUE_IDS.length}` },
];

const ruleTiles = (coverage: IRuleCoverage | null, totals?: Record<string, number>) => {
  const known = coverage?.wazuhAvailable;
  return [
    { label: 'Raises alerts', value: totals?.alerts ?? 0 },
    { label: 'Events only', value: known ? (totals?.events ?? 0) : '—' },
    { label: 'No rule', value: known ? (totals?.none ?? 0) : '—' },
    { label: 'Alert level', value: coverage?.alertLevel ?? 0 },
  ];
};

const LoadError: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => (
  <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
    <p className="text-sm text-high">{message}</p>
    <Button size="sm" variant="outline" onClick={onRetry}>
      Try again
    </Button>
  </div>
);

export const MitrePage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useMemo(() => stateFromParams(searchParams), [searchParams]);
  const { filters, view, technique } = state;
  const { counts, firstLoad, refreshing, error, reload } = useTechniqueCounts(filters);
  const rules = useRuleCoverage();
  const matrix = useMemo(() => buildMatrix(counts?.techniques ?? []), [counts]);
  const coverage = useMemo(() => rules.data && buildCoverage(rules.data), [rules.data]);
  const agents = useAgentOptions(filters.agentId);
  const showsRules = view === 'rules';

  const show = (patch: Partial<IMatrixState>) =>
    setSearchParams(stateToParams({ ...state, ...patch }), { replace: true });
  const open = (id: string) => show({ technique: id });
  const refresh = () => {
    reload();
    rules.reload();
  };

  const hasActiveFilters = filtersKey(filters) !== '';
  const noAlertsText = hasActiveFilters
    ? 'No alerts match these filters.'
    : 'No open alerts in the last 30 days.';
  const opened = counts?.techniques.find(({ id }) => id === technique);
  // An id that is neither MITRE's nor in the alerts or rules was mistyped in the URL.
  const isKnown =
    !!technique &&
    (!!opened ||
      MAIN_TECHNIQUE_IDS.includes(technique) ||
      !!rules.data?.techniques.some(({ id }) => id === technique));

  const emptyText = (): string | null => {
    if (!counts || counts.techniques.length > 0) return null;
    if (counts.total === 0) return noAlertsText;
    return counts.total === 1
      ? 'The one matching alert has no MITRE technique.'
      : `None of these ${counts.total} alerts has a MITRE technique.`;
  };
  const empty = emptyText();

  const alertView = () => {
    if (error) return <LoadError message={error} onRetry={reload} />;
    if (firstLoad) return <MatrixSkeleton />;
    return (
      <>
        {empty && <p className="px-4 py-12 text-center text-sm text-muted">{empty}</p>}
        <MitreMatrix
          matrix={matrix}
          view={view}
          refreshing={refreshing}
          selectedId={technique}
          onOpen={open}
        />
      </>
    );
  };

  const ruleView = () => {
    if (rules.error) return <LoadError message={rules.error} onRetry={rules.reload} />;
    if (!rules.data || !coverage) return <MatrixSkeleton />;
    return (
      <>
        {!rules.data.wazuhAvailable && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-2 text-sm text-high"
          >
            Wazuh's rules couldn't be read. Only SIEMple's own rules are shown.
            <Button size="sm" variant="outline" onClick={rules.reload}>
              Try again
            </Button>
          </div>
        )}
        <CoverageMatrix
          matrix={coverage}
          refreshing={rules.loading}
          selectedId={technique}
          onOpen={open}
        />
      </>
    );
  };

  return (
    <Page wide>
      <PageHeader
        crumbs={[{ label: 'MITRE ATT&CK' }]}
        title="MITRE ATT&CK"
        description={showsRules ? DESCRIPTIONS.rules : DESCRIPTIONS.alerts}
      />

      <StatTiles
        className="grid-cols-2 sm:grid-cols-2 lg:grid-cols-4"
        loading={showsRules ? !rules.data || !!rules.error : !counts || !!error}
        stats={
          showsRules ? ruleTiles(rules.data, coverage?.totals) : alertTiles(counts, matrix.seen)
        }
      />

      <Panel className="bg-raised/30">
        <MatrixFilters
          filters={filters}
          view={view}
          agents={agents}
          loading={showsRules ? rules.loading : firstLoad || refreshing}
          hasActiveFilters={hasActiveFilters}
          onChange={(patch) => show({ filters: { ...filters, ...patch } })}
          onView={(next) => show({ view: next })}
          onClear={() => show({ filters: DEFAULT_FILTERS })}
          onRefresh={refresh}
        />
        {showsRules ? ruleView() : alertView()}
      </Panel>

      <p className="text-xs text-subtle">
        ATT&amp;CK Enterprise {MITRE_VERSION}. © 2026 The MITRE Corporation. This work is reproduced
        and distributed with the permission of The MITRE Corporation.
      </p>

      {technique && isKnown && (
        <TechniqueDrawer
          id={technique}
          technique={error ? undefined : opened}
          loading={firstLoad}
          error={error}
          filters={filters}
          noAlertsText={noAlertsText}
          coverage={rules.data}
          coverageError={rules.error}
          onClose={() => show({ technique: null })}
        />
      )}
    </Page>
  );
};
