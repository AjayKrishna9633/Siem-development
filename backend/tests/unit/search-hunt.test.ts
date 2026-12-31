import { describe, expect, it, vi } from 'vitest';
import type { IHuntRepository } from '../../src/application/interfaces/repositories/hunt.repository.interface.ts';
import type { IHuntQuery } from '../../src/application/types/use-case/hunt.types.ts';
import { SearchHuntUseCase } from '../../src/application/use-cases/hunts/search-hunt.usecase.ts';
import { RuleOperator } from '../../src/domain/enums/DetectionRule.ts';
import { UserRole } from '../../src/domain/enums/UserRole.ts';
import * as permissions from '../../src/domain/policies/permissions.policy.ts';

vi.mock('../../src/domain/policies/permissions.policy.ts', { spy: true });

const NOW = new Date('2026-12-31T12:00:00Z');
const LEVEL = { field: 'rule_level', op: RuleOperator.GTE, value: 3 };

const setup = () => {
  const findPage = vi.fn<IHuntRepository['findPage']>().mockResolvedValue([]);
  const useCase = new SearchHuntUseCase({ findPage }, { now: () => NOW });
  const run = (query: IHuntQuery) =>
    useCase.execute({ actor: { userId: 'u', role: UserRole.T1_ANALYST }, query, limit: 50 });
  return { findPage, run };
};

describe('SearchHuntUseCase', () => {
  // Every real role may read events, so the endpoint's tests can't reach this.
  it('refuses someone without alerts.view', async () => {
    vi.mocked(permissions.hasPermission).mockReturnValueOnce(false);
    const { run, findPage } = setup();
    await expect(run({ conditions: [LEVEL] })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(permissions.hasPermission).toHaveBeenCalledWith(UserRole.T1_ANALYST, 'alerts.view');
    expect(findPage).not.toHaveBeenCalled();
  });

  it('checks the conditions itself', async () => {
    const { run, findPage } = setup();
    const audit = { field: 'action', op: RuleOperator.EQUALS, value: 'auth.login.failure' };
    for (const conditions of [[], [audit], [LEVEL, { ...LEVEL, value: 99 }]]) {
      await expect(run({ conditions })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(findPage).not.toHaveBeenCalled();
  });

  it('asks for one row more than the page, of the last 7 days, for 5 seconds at most', async () => {
    const { run, findPage } = setup();
    await run({ conditions: [LEVEL] });
    const from = new Date('2026-12-24T12:00:00Z');
    expect(findPage).toHaveBeenCalledWith(
      { conditions: [LEVEL], q: undefined, from },
      null,
      51,
      5000,
    );
  });
});
