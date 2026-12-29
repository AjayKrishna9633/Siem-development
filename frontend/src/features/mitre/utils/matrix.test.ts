import { describe, expect, it } from 'vitest';
import type { Severity } from '@/lib/severity.ts';
import type { ITechniqueCount } from '../types/mitre.types.ts';
import { alertsPath, stateFromParams, stateToParams } from './filters.ts';
import { buildMatrix, tacticNames } from './matrix.ts';

const counted = (id: string, severities: Partial<Record<Severity, number>>): ITechniqueCount => ({
  id,
  count: Object.values(severities).reduce((sum, n) => sum + n, 0),
  severities: { low: 0, medium: 0, high: 0, critical: 0, ...severities },
  subTechniques: [],
});

const column = (matrix: ReturnType<typeof buildMatrix>, name: string) => {
  const found = matrix.columns.find((c) => c.name === name);
  if (!found) throw new Error(`No column ${name}`);
  return found;
};

describe('buildMatrix', () => {
  it('has 15 tactics and 259 cells, also without alerts', () => {
    const matrix = buildMatrix([]);
    expect(matrix.columns).toHaveLength(15);
    expect(matrix.columns.flatMap((c) => c.cells)).toHaveLength(259);
    expect(matrix.seen).toBe(0);
    expect(matrix.other).toEqual([]);
  });

  it('shows a technique in each of its tactics, but counts it once', () => {
    const matrix = buildMatrix([counted('T1098', { high: 3 })]);
    for (const name of ['Persistence', 'Privilege Escalation']) {
      expect(column(matrix, name).seen).toBe(1);
      expect(column(matrix, name).cells[0]).toEqual({
        id: 'T1098',
        name: 'Account Manipulation',
        count: 3,
        worst: 'high',
      });
    }
    expect(column(matrix, 'Impact').seen).toBe(0);
    expect(matrix.seen).toBe(1);
  });

  it('puts the worst severity first, then the most alerts, then techniques without any', () => {
    const matrix = buildMatrix([
      counted('T1003', { low: 200 }),
      counted('T1110', { low: 9, critical: 1 }),
      counted('T1040', { medium: 2 }),
      counted('T1056', { medium: 5 }),
    ]);
    const ids = column(matrix, 'Credential Access').cells.map((cell) => cell.id);
    expect(ids.slice(0, 4)).toEqual(['T1110', 'T1056', 'T1040', 'T1003']);
    expect(ids).toHaveLength(18);
  });

  it('keeps techniques without a place apart', () => {
    const matrix = buildMatrix([counted('T1043', { low: 2 }), counted('T9999', { high: 1 })]);
    expect(matrix.other.map((cell) => [cell.id, cell.name, cell.count])).toEqual([
      ['T9999', null, 1],
      ['T1043', null, 2],
    ]);
    expect(matrix.seen).toBe(0);
  });

  it('names the tactics of a technique in matrix order', () => {
    expect(tacticNames('T1098')).toEqual(['Persistence', 'Privilege Escalation']);
    expect(tacticNames('T1043')).toEqual([]);
    expect(tacticNames('constructor')).toEqual([]);
  });
});

describe('matrix URL', () => {
  const read = (query: string) => stateFromParams(new URLSearchParams(query));

  it('round-trips, and drops what is not valid or not offered here', () => {
    const query = 'status=closed&severity=high&agent=001&range=7d&view=all&technique=T1110';
    expect(stateToParams(read(query)).toString()).toBe(query);
    expect(
      stateToParams(read('status=x&view=y&technique=brute&owner=mine&escalated=true')).toString(),
    ).toBe('');
  });

  it("opens a sub-technique's main technique", () => {
    expect(read('technique=T1110.001').technique).toBe('T1110');
  });

  it('links to the alerts with the same filters', () => {
    const { filters } = read('severity=high&agent=001&range=7d&view=all');
    expect(alertsPath(filters, 'T1110.001')).toBe(
      '/alerts?severity=high&agent=001&technique=T1110.001&range=7d',
    );
    expect(alertsPath(filters, 'not an id')).toBeNull();
  });
});
