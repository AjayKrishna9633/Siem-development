import type { Severity } from '@/lib/severity.ts';
import { MITRE_TACTICS, MITRE_TECHNIQUE_TACTICS } from '../constants/mitreTactics.ts';
import { MITRE_TECHNIQUES } from '../constants/mitreTechniques.ts';
import type { IMatrix, IMatrixCell, ITechniqueCount } from '../types/mitre.types.ts';

export const SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'low'];

export const MAIN_TECHNIQUE_IDS = Object.keys(MITRE_TECHNIQUE_TACTICS);

const hasCell = (id: string): boolean => Object.hasOwn(MITRE_TECHNIQUE_TACTICS, id);

const toCell = (id: string, counted?: ITechniqueCount): IMatrixCell => ({
  id,
  name: MITRE_TECHNIQUES[id] ?? null,
  count: counted?.count ?? 0,
  worst: SEVERITIES.find((severity) => counted && counted.severities[severity] > 0) ?? null,
});

const rank = (cell: IMatrixCell): number =>
  cell.worst ? SEVERITIES.indexOf(cell.worst) : SEVERITIES.length;

// Worst severity first, then most alerts.
const byUrgency = (a: IMatrixCell, b: IMatrixCell): number =>
  rank(a) - rank(b) || b.count - a.count || a.id.localeCompare(b.id);

export const buildMatrix = (techniques: readonly ITechniqueCount[]): IMatrix => {
  const counted = new Map(techniques.map((technique) => [technique.id, technique]));
  const cells = MAIN_TECHNIQUE_IDS.map((id) => toCell(id, counted.get(id))).sort(byUrgency);
  return {
    columns: MITRE_TACTICS.map(({ id, name }) => {
      const own = cells.filter((cell) => MITRE_TECHNIQUE_TACTICS[cell.id].includes(id));
      return { id, name, cells: own, seen: own.filter((cell) => cell.count > 0).length };
    }),
    other: techniques
      .filter(({ id }) => !hasCell(id))
      .map((technique) => toCell(technique.id, technique))
      .sort(byUrgency),
    seen: cells.filter((cell) => cell.count > 0).length,
  };
};

export const tacticNames = (id: string): string[] =>
  hasCell(id)
    ? MITRE_TACTICS.filter((tactic) => MITRE_TECHNIQUE_TACTICS[id].includes(tactic.id)).map(
        (tactic) => tactic.name,
      )
    : [];

export const alertCount = (count: number): string => `${count} alert${count === 1 ? '' : 's'}`;
