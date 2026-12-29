import { MITRE_TACTICS, MITRE_TECHNIQUE_TACTICS } from '../constants/mitreTactics.ts';
import { MITRE_TECHNIQUES } from '../constants/mitreTechniques.ts';
import type {
  CoverageState,
  ICoverageCell,
  ICoverageMatrix,
  IRuleCoverage,
} from '../types/mitre.types.ts';
import { MAIN_TECHNIQUE_IDS } from './matrix.ts';

export const COVERAGE_LABELS: Record<CoverageState, string> = {
  alerts: 'Raises alerts',
  events: 'Events only',
  unknown: 'Unknown',
  none: 'No rule',
};

// The order in a column.
const ORDER = Object.keys(COVERAGE_LABELS) as CoverageState[];

export const coverageState = (coverage: IRuleCoverage, id: string): CoverageState => {
  const technique = coverage.techniques.find((t) => t.id === id);
  const alerting = technique?.wazuh?.alerting ?? 0;
  if (alerting > 0 || technique?.rules.some((rule) => rule.enabled)) return 'alerts';
  // Without Wazuh's rules there is no telling that nothing looks for it.
  if (!coverage.wazuhAvailable) return 'unknown';
  return technique?.wazuh?.eventsOnly ? 'events' : 'none';
};

const byState = (a: ICoverageCell, b: ICoverageCell): number =>
  ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.id.localeCompare(b.id);

export const buildCoverage = (coverage: IRuleCoverage): ICoverageMatrix => {
  const toCell = (id: string): ICoverageCell => ({
    id,
    name: MITRE_TECHNIQUES[id] ?? null,
    state: coverageState(coverage, id),
  });
  const cells = MAIN_TECHNIQUE_IDS.map(toCell).sort(byState);
  const totals: Record<CoverageState, number> = { alerts: 0, events: 0, unknown: 0, none: 0 };
  for (const { state } of cells) totals[state] += 1;
  return {
    columns: MITRE_TACTICS.map(({ id, name }) => ({
      id,
      name,
      cells: cells.filter((cell) => MITRE_TECHNIQUE_TACTICS[cell.id].includes(id)),
    })),
    other: coverage.techniques
      .filter(({ id }) => !MAIN_TECHNIQUE_IDS.includes(id))
      .map(({ id }) => toCell(id))
      .sort(byState),
    totals,
  };
};
