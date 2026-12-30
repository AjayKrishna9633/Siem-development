import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IScaScoreRepository } from '../../src/application/interfaces/repositories/sca-score.repository.interface.ts';
import type { ILogger } from '../../src/application/interfaces/services/logger.interface.ts';
import {
  SCA_SYNC_PAUSE_MS,
  SyncScaScoresUseCase,
} from '../../src/application/use-cases/agents/sync-sca-scores.usecase.ts';
import { AgentStatus } from '../../src/domain/enums/AgentStatus.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../src/domain/enums/ErrorMessage.ts';
import { AppError } from '../../src/domain/errors/AppError.ts';
import { FakeAgentManager, makeAgent } from '../helpers/fake-agent-manager.ts';
import { FakeAgentSca, makeScaPolicy } from '../helpers/fake-agent-sca.ts';

const NOW = new Date('2026-12-29T10:00:00Z');

describe('SyncScaScoresUseCase', () => {
  const manager = new FakeAgentManager();
  const sca = new FakeAgentSca();
  const save = vi.fn<IScaScoreRepository['save']>();
  const pause = vi.fn<(ms: number) => Promise<void>>();
  const pickStart = vi.fn<(count: number) => number>();
  const warn = vi.fn();
  const logger = { warn, child: () => logger } as unknown as ILogger;
  // Agents Wazuh gives no answer for.
  const broken = new Set<string>();
  const asked: string[] = [];

  const useCase = new SyncScaScoresUseCase(
    manager,
    {
      listPolicies: async (id) => {
        asked.push(id);
        if (broken.has(id)) {
          throw new AppError(
            AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
            ErrorMessage.AGENT_MANAGER_UNAVAILABLE,
          );
        }
        return sca.listPolicies(id);
      },
      listChecks: (id, policyId, query) => sca.listChecks(id, policyId, query),
    },
    { save, findCurrent: vi.fn(), findHistory: vi.fn(), deleteCheckedBefore: vi.fn() },
    { now: () => NOW },
    { pause, pickStart },
    logger,
  );

  // Each with one policy, in this order.
  const addAgents = (...ids: string[]) => {
    manager.agents = ids.map((wazuhId) => makeAgent({ wazuhId, registeredAt: null }));
    for (const id of ids) sca.policies.set(id, [makeScaPolicy('cis')]);
  };
  const savedAgents = () => save.mock.calls.map(([id]) => id);

  beforeEach(() => {
    manager.reset();
    sca.reset();
    broken.clear();
    asked.length = 0;
    save.mockReset().mockResolvedValue();
    pause.mockReset().mockResolvedValue();
    pickStart.mockReset().mockReturnValue(0);
    warn.mockReset();
  });

  it("saves an agent's policies together, with the time they were read", async () => {
    addAgents('001');
    sca.policies.set('001', [
      // Wazuh cuts 49.6 down to 49. Its number is kept, so both pages show the same score.
      makeScaPolicy('cis', { name: 'CIS', passed: 112, failed: 114, score: 49 }),
      makeScaPolicy('custom'),
    ]);
    expect(await useCase.execute()).toEqual({
      agents: 1,
      saved: 2,
      skipped: 0,
      failed: 0,
      stoppedEarly: false,
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(
      '001',
      [
        {
          policyId: 'cis',
          policyName: 'CIS',
          passed: 112,
          failed: 114,
          notApplicable: 1,
          total: 5,
          score: 49,
          lastScanAt: new Date('2026-12-18T03:53:27Z'),
        },
        expect.objectContaining({ policyId: 'custom' }),
      ],
      NOW,
    );
  });

  it('gives no score when nothing was assessed, and keeps a real 0', async () => {
    addAgents('001');
    sca.policies.set('001', [
      makeScaPolicy('nothing', { passed: 0, failed: 0, score: 0 }),
      makeScaPolicy('all_failed', { passed: 0, failed: 4, score: 0 }),
    ]);
    await useCase.execute();
    expect(save.mock.calls[0]?.[1].map((s) => s.score)).toEqual([null, 0]);
  });

  it.each([
    ['no scan time', makeScaPolicy('bad', { lastScanAt: null })],
    ['an unreadable scan time', makeScaPolicy('bad', { lastScanAt: 'yesterday' })],
    ['an id Wazuh would not use', makeScaPolicy('bad id')],
  ])('skips and counts a policy with %s', async (_, bad) => {
    addAgents('001');
    sca.policies.set('001', [bad, makeScaPolicy('good')]);
    expect(await useCase.execute()).toMatchObject({ saved: 1, skipped: 1 });
    expect(save.mock.calls[0]?.[1].map((s) => s.policyId)).toEqual(['good']);
  });

  it('keeps the last of a policy listed twice', async () => {
    addAgents('001');
    sca.policies.set('001', [
      makeScaPolicy('cis', { passed: 1 }),
      makeScaPolicy('cis', { passed: 2 }),
    ]);
    expect(await useCase.execute()).toMatchObject({ saved: 1, skipped: 0 });
    expect(save.mock.calls[0]?.[1]).toMatchObject([{ policyId: 'cis', passed: 2 }]);
  });

  it('saves nothing for an agent without policies', async () => {
    addAgents('001');
    sca.policies.set('001', []);
    expect(await useCase.execute()).toMatchObject({ agents: 1, saved: 0, skipped: 0 });
    expect(save).not.toHaveBeenCalled();
  });

  it('leaves out agents that never connected, without counting them', async () => {
    addAgents('001', '002', '003', '004');
    manager.agents[1]!.status = AgentStatus.NEVER_CONNECTED;
    manager.agents[2]!.status = AgentStatus.DISCONNECTED;
    manager.agents[3]!.status = AgentStatus.PENDING;
    expect(await useCase.execute()).toMatchObject({ agents: 3, saved: 3, skipped: 0 });
    expect(asked).toEqual(['001', '003', '004']);
  });

  it('does nothing without agents', async () => {
    expect(await useCase.execute()).toMatchObject({ agents: 0, stoppedEarly: false });
    expect(pickStart).not.toHaveBeenCalled();
  });

  it('carries on after an agent Wazuh gives no answer for', async () => {
    addAgents('001', '002', '003');
    broken.add('002');
    expect(await useCase.execute()).toMatchObject({ agents: 3, saved: 2, failed: 1 });
    expect(savedAgents()).toEqual(['001', '003']);
  });

  it('stops after three failures in a row', async () => {
    addAgents('001', '002', '003', '004', '005');
    ['002', '003', '004'].forEach((id) => broken.add(id));
    expect(await useCase.execute()).toEqual({
      agents: 4,
      saved: 1,
      skipped: 0,
      failed: 3,
      stoppedEarly: true,
    });
    expect(asked).not.toContain('005');
  });

  it.each([
    ['a success', false],
    ['an agent removed during the run', true],
  ])('starts counting failures again after %s', async (_, removed) => {
    addAgents('001', '002', '003', '004', '005', '006');
    ['001', '002', '004', '005'].forEach((id) => broken.add(id));
    if (removed) sca.policies.delete('003');
    expect(await useCase.execute()).toMatchObject({
      agents: 6,
      failed: 4,
      skipped: removed ? 1 : 0,
      stoppedEarly: false,
    });
    expect(savedAgents()).toEqual(removed ? ['006'] : ['003', '006']);
  });

  it('starts at the picked agent and still reaches every one', async () => {
    addAgents('001', '002', '003');
    pickStart.mockReturnValue(2);
    await useCase.execute();
    expect(pickStart).toHaveBeenCalledWith(3);
    expect(asked).toEqual(['003', '001', '002']);
  });

  it('pauses between agents, also after a failure, but not before the first', async () => {
    addAgents('001', '002', '003');
    broken.add('001');
    await useCase.execute();
    expect(pause.mock.calls).toEqual([[SCA_SYNC_PAUSE_MS], [SCA_SYNC_PAUSE_MS]]);
  });

  it('warns when the agent list is full', async () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        makeAgent({ wazuhId: String(i), status: AgentStatus.NEVER_CONNECTED }),
      );
    manager.agents = many(499);
    await useCase.execute();
    expect(warn).not.toHaveBeenCalled();
    manager.agents = many(500);
    await useCase.execute();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('passes on a database error, and a Wazuh that cannot list agents', async () => {
    addAgents('001', '002');
    save.mockRejectedValue(new Error('database down'));
    await expect(useCase.execute()).rejects.toThrow('database down');
    expect(asked).toEqual(['001']);
    manager.down = true;
    await expect(useCase.execute()).rejects.toThrow(AppError);
  });
});
