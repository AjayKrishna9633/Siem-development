import { describe, expect, it } from 'vitest';
import type { IRuleCoverage } from '../types/mitre.types.ts';
import { buildCoverage } from './coverage.ts';

const own = (enabled: boolean) => [{ id: 'r', name: 'Rule', enabled }];
const coverage = (
  techniques: IRuleCoverage['techniques'],
  wazuhAvailable = true,
): IRuleCoverage => ({ alertLevel: 10, wazuhAvailable, techniques });

const stateIn = (matrix: ReturnType<typeof buildCoverage>, id: string) =>
  matrix.columns.flatMap((column) => column.cells).find((cell) => cell.id === id)?.state;

describe('buildCoverage', () => {
  it('tells what the rules can do about each technique', () => {
    const matrix = buildCoverage(
      coverage([
        { id: 'T1110', rules: own(true), wazuh: { alerting: 0, eventsOnly: 3 } },
        { id: 'T1040', rules: [], wazuh: { alerting: 1, eventsOnly: 0 } },
        { id: 'T1056', rules: own(false), wazuh: { alerting: 0, eventsOnly: 2 } },
        { id: 'T1003', rules: own(false), wazuh: { alerting: 0, eventsOnly: 0 } },
      ]),
    );
    expect(stateIn(matrix, 'T1110')).toBe('alerts');
    expect(stateIn(matrix, 'T1040')).toBe('alerts');
    expect(stateIn(matrix, 'T1056')).toBe('events');
    expect(stateIn(matrix, 'T1003')).toBe('none');
    expect(matrix.totals).toEqual({ alerts: 2, events: 1, unknown: 0, none: 224 });

    const credentials = matrix.columns.find((c) => c.name === 'Credential Access');
    expect(credentials?.cells.slice(0, 4).map((cell) => cell.id)).toEqual([
      'T1040',
      'T1110',
      'T1056',
      'T1003',
    ]);
  });

  it("never says 'no rule' when Wazuh's rules couldn't be read", () => {
    const matrix = buildCoverage(
      coverage(
        [
          { id: 'T1110', rules: own(true), wazuh: null },
          { id: 'T1003', rules: own(false), wazuh: null },
        ],
        false,
      ),
    );
    expect(stateIn(matrix, 'T1110')).toBe('alerts');
    expect(stateIn(matrix, 'T1003')).toBe('unknown');
    expect(matrix.totals).toEqual({ alerts: 1, events: 0, unknown: 226, none: 0 });
  });

  it('keeps techniques without a place apart', () => {
    const matrix = buildCoverage(coverage([{ id: 'T1043', rules: own(true), wazuh: null }]));
    expect(matrix.other).toEqual([{ id: 'T1043', name: null, state: 'alerts' }]);
    expect(matrix.totals.alerts).toBe(0);
  });
});
