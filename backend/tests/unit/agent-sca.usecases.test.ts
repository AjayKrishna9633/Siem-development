import { describe, expect, it, vi } from 'vitest';
import {
  GetScaScoreHistoryUseCase,
  ListAgentScaChecksUseCase,
  ListAgentScaPoliciesUseCase,
} from '../../src/application/use-cases/agents/agent-sca.usecases.ts';
import type { IAgentSca } from '../../src/application/interfaces/services/agent-sca.interface.ts';
import type { IActor } from '../../src/application/types/use-case/actor.types.ts';
import { UserRole } from '../../src/domain/enums/UserRole.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';
import { AppError } from '../../src/domain/errors/AppError.ts';
import { Permission } from '../../src/domain/enums/Permission.ts';
import { makeScaCheck, makeScaPolicy } from '../helpers/fake-agent-sca.ts';

// Every real role can view agents, so the policy that decides it is replaced for the denial case.
const { hasPermission } = vi.hoisted(() => ({ hasPermission: vi.fn() }));
vi.mock('../../src/domain/policies/permissions.policy.ts', () => ({ hasPermission }));

const actor: IActor = { userId: 't1', role: UserRole.T1_ANALYST };

const source = (): IAgentSca & {
  listPolicies: ReturnType<typeof vi.fn>;
  listChecks: ReturnType<typeof vi.fn>;
} => ({
  listPolicies: vi.fn().mockResolvedValue([makeScaPolicy('p')]),
  listChecks: vi.fn().mockResolvedValue({ items: [makeScaCheck(1)], total: 41 }),
});

describe('Agent SCA use cases', () => {
  it('list the policies for a role that can view agents', async () => {
    hasPermission.mockReturnValue(true);
    const sca = source();
    const policies = await new ListAgentScaPoliciesUseCase(sca).execute({
      actor,
      wazuhId: '006',
    });
    expect(policies).toHaveLength(1);
    expect(hasPermission).toHaveBeenCalledWith(UserRole.T1_ANALYST, Permission.AGENTS_VIEW);
    expect(sca.listPolicies).toHaveBeenCalledWith('006');
  });

  it('list a page of checks with the limit and offset that were asked for', async () => {
    hasPermission.mockReturnValue(true);
    const sca = source();
    const query = { limit: 20, offset: 40, result: 'failed' as const, search: 'ssh' };
    const page = await new ListAgentScaChecksUseCase(sca).execute({
      actor,
      wazuhId: '006',
      policyId: 'p',
      query,
    });
    expect(page).toMatchObject({ total: 41, limit: 20, offset: 40 });
    expect(sca.listChecks).toHaveBeenCalledWith('006', 'p', query);
  });

  it('refuse a role without AGENTS_VIEW before reading Wazuh', async () => {
    hasPermission.mockReturnValue(false);
    const sca = source();
    const policies = await new ListAgentScaPoliciesUseCase(sca)
      .execute({ actor, wazuhId: '006' })
      .catch((e: unknown) => e);
    const checks = await new ListAgentScaChecksUseCase(sca)
      .execute({ actor, wazuhId: '006', policyId: 'p', query: { limit: 1, offset: 0 } })
      .catch((e: unknown) => e);
    for (const err of [policies, checks]) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe(AppErrorCode.FORBIDDEN);
    }
    expect(sca.listPolicies).not.toHaveBeenCalled();
    expect(sca.listChecks).not.toHaveBeenCalled();
  });

  it('read the score history of the last days, for a role that can view agents', async () => {
    const findHistory = vi.fn().mockResolvedValue({ points: [], checkedAt: null });
    const history = new GetScaScoreHistoryUseCase(
      { findHistory, save: vi.fn(), findCurrent: vi.fn(), deleteCheckedBefore: vi.fn() },
      { now: () => new Date('2026-12-29T18:00:00Z') },
    );
    const input = { actor, wazuhId: '006', policyId: 'p', days: 30 };
    hasPermission.mockReturnValue(true);
    expect(await history.execute(input)).toEqual({ points: [], checkedAt: null });
    expect(findHistory).toHaveBeenCalledWith('006', 'p', new Date('2026-11-29T18:00:00Z'));

    findHistory.mockClear();
    hasPermission.mockReturnValue(false);
    await expect(history.execute(input)).rejects.toMatchObject({ code: AppErrorCode.FORBIDDEN });
    expect(findHistory).not.toHaveBeenCalled();
  });
});
