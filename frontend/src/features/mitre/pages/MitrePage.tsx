import React, { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { StatTiles } from '@/components/common/StatTiles.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Panel } from '@/components/ui/Panel.tsx';
import { useAgentOptions } from '@/features/agents';
import { MatrixFilters } from '../components/MatrixFilters.tsx';
import { MatrixSkeleton, MitreMatrix } from '../components/MitreMatrix.tsx';
import { TechniqueDrawer } from '../components/TechniqueDrawer.tsx';
import { MITRE_VERSION } from '../constants/mitreTactics.ts';
import { useTechniqueCounts } from '../hooks/useTechniqueCounts.ts';
import {
  DEFAULT_FILTERS,
  filtersKey,
  stateFromParams,
  stateToParams,
  type IMatrixState,
} from '../utils/filters.ts';
import { buildMatrix, MAIN_TECHNIQUE_IDS } from '../utils/matrix.ts';

export const MitrePage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useMemo(() => stateFromParams(searchParams), [searchParams]);
  const { filters, view, technique } = state;
  const { counts, firstLoad, refreshing, error, reload } = useTechniqueCounts(filters);
  const matrix = useMemo(() => buildMatrix(counts?.techniques ?? []), [counts]);
  const agents = useAgentOptions(filters.agentId);

  const show = (patch: Partial<IMatrixState>) =>
    setSearchParams(stateToParams({ ...state, ...patch }), { replace: true });

  const hasActiveFilters = filtersKey(filters) !== '';
  const opened = counts?.techniques.find(({ id }) => id === technique);
  // An id that is neither MITRE's nor in the alerts was mistyped in the URL.
  const isKnown = !!opened || (!!technique && MAIN_TECHNIQUE_IDS.includes(technique));

  const emptyText = (): string | null => {
    if (!counts || counts.techniques.length > 0) return null;
    if (counts.total > 0) {
      return counts.total === 1
        ? 'The one matching alert has no MITRE technique.'
        : `None of these ${counts.total} alerts has a MITRE technique.`;
    }
    return hasActiveFilters
      ? 'No alerts match these filters.'
      : 'No open alerts in the last 30 days.';
  };
  const empty = emptyText();

  return (
    <Page wide>
      <PageHeader
        crumbs={[{ label: 'MITRE ATT&CK' }]}
        title="MITRE ATT&CK"
        description="Alerts by attack technique. An empty place means no alerts, not that you are protected."
      />

      <StatTiles
        className="grid-cols-2 sm:grid-cols-2 lg:grid-cols-4"
        loading={!counts || !!error}
        stats={[
          { label: 'Alerts', value: counts?.total ?? 0 },
          { label: 'With a technique', value: (counts?.total ?? 0) - (counts?.untagged ?? 0) },
          { label: 'No technique', value: counts?.untagged ?? 0 },
          { label: 'Techniques seen', value: `${matrix.seen} of ${MAIN_TECHNIQUE_IDS.length}` },
        ]}
      />

      <Panel className="bg-raised/30">
        <MatrixFilters
          filters={filters}
          view={view}
          agents={agents}
          loading={firstLoad || refreshing}
          hasActiveFilters={hasActiveFilters}
          onChange={(patch) => show({ filters: { ...filters, ...patch } })}
          onView={(next) => show({ view: next })}
          onClear={() => show({ filters: DEFAULT_FILTERS })}
          onRefresh={reload}
        />

        {error ? (
          <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <p className="text-sm text-high">{error}</p>
            <Button size="sm" variant="outline" onClick={reload}>
              Try again
            </Button>
          </div>
        ) : firstLoad ? (
          <MatrixSkeleton />
        ) : (
          <>
            {empty && <p className="px-4 py-12 text-center text-sm text-muted">{empty}</p>}
            <MitreMatrix
              matrix={matrix}
              view={view}
              refreshing={refreshing}
              selectedId={technique}
              onOpen={(id) => show({ technique: id })}
            />
          </>
        )}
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
          onClose={() => show({ technique: null })}
        />
      )}
    </Page>
  );
};
