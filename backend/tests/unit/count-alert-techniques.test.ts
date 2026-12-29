import { describe, expect, it, vi } from 'vitest';
import type { IAlertRepository } from '../../src/application/interfaces/repositories/alert.repository.interface.ts';
import type {
  IAlertFilter,
  IAlertTechniqueGroup,
} from '../../src/application/types/use-case/alert.types.ts';
import { CountAlertTechniquesUseCase } from '../../src/application/use-cases/alerts/count-alert-techniques.usecase.ts';
import { AlertSeverity } from '../../src/domain/enums/AlertSeverity.ts';
import { UserRole } from '../../src/domain/enums/UserRole.ts';

const { LOW, HIGH } = AlertSeverity;
const NOW = new Date('2026-12-29T00:00:00Z');
const actor = { userId: 'u1', role: UserRole.T1_ANALYST } as never;

const count = async (...groups: [string[], AlertSeverity, number][]) => {
  const countByTechniques = vi.fn((_filter: IAlertFilter) =>
    Promise.resolve(
      groups.map(([mitreIds, severity, n]): IAlertTechniqueGroup => ({
        mitreIds,
        severity,
        count: n,
      })),
    ),
  );
  const useCase = new CountAlertTechniquesUseCase(
    { countByTechniques } as unknown as IAlertRepository,
    { now: () => NOW } as never,
  );
  return { result: await useCase.execute({ actor, query: {} }), countByTechniques };
};

describe('counting alerts by technique', () => {
  it('counts an alert once for a technique and its sub-techniques', async () => {
    const { result } = await count(
      [['T1110', 'T1110.001', 'T1110.003'], HIGH, 2],
      [['T1110.001'], LOW, 3],
    );
    expect(result).toEqual({
      total: 5,
      untagged: 0,
      techniques: [
        {
          id: 'T1110',
          count: 5,
          severities: { low: 3, medium: 0, high: 2, critical: 0 },
          subTechniques: [
            { id: 'T1110.001', count: 5 },
            { id: 'T1110.003', count: 2 },
          ],
        },
      ],
    });
  });

  it('counts replaced ids under the id in use now, once', async () => {
    const { result } = await count([['T1562.001', 'T1562.002', 'T1685'], HIGH, 1]);
    expect(result.techniques).toMatchObject([
      { id: 'T1685', count: 1, subTechniques: [{ id: 'T1685.001', count: 1 }] },
    ]);
  });

  it('counts an alert in each of its techniques, sorted, and keeps ids it does not know', async () => {
    const { result } = await count([['T9999.001', 'T1078', 'T1043'], HIGH, 4], [[], LOW, 7]);
    expect(result.total).toBe(11);
    expect(result.untagged).toBe(7);
    expect(result.techniques.map((t) => [t.id, t.count])).toEqual([
      ['T1043', 4],
      ['T1078', 4],
      ['T9999', 4],
    ]);
  });

  it('is empty without alerts, and asks for open alerts of the last 30 days', async () => {
    const { result, countByTechniques } = await count();
    expect(result).toEqual({ total: 0, untagged: 0, techniques: [] });
    expect(countByTechniques.mock.calls[0]?.[0]).toMatchObject({
      statuses: ['new', 'acknowledged', 'investigating'],
      from: new Date('2026-11-29T00:00:00Z'),
    });
  });
});
