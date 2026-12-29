import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IAlertRepository } from '../../src/application/interfaces/repositories/alert.repository.interface.ts';
import type { ISecurityEventRepository } from '../../src/application/interfaces/repositories/security-event.repository.interface.ts';
import type { ICacheService } from '../../src/application/interfaces/services/cache.service.interface.ts';
import type { IAgentAlertCount } from '../../src/application/types/use-case/alert.types.ts';
import { GetAgentOverviewUseCase } from '../../src/application/use-cases/agents/get-agent-overview.usecase.ts';
import { AgentStatus } from '../../src/domain/enums/AgentStatus.ts';
import { AlertSeverity } from '../../src/domain/enums/AlertSeverity.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';
import { Permission } from '../../src/domain/enums/Permission.ts';
import { UserRole } from '../../src/domain/enums/UserRole.ts';
import type { ICurrentScaScore } from '../../src/domain/types/agent-sca.types.ts';
import { FakeAgentManager, makeAgent } from '../helpers/fake-agent-manager.ts';

// Every real role has both permissions, so the policy is replaced for the denial cases.
const { hasPermission } = vi.hoisted(() => ({
  hasPermission: vi.fn<(role: string, permission: string) => boolean>(),
}));
vi.mock('../../src/domain/policies/permissions.policy.ts', () => ({ hasPermission }));

const NOW = new Date('2026-12-29T18:00:00Z');
const actor = { userId: 'u', role: UserRole.T1_ANALYST };
const { LOW, MEDIUM, HIGH, CRITICAL } = AlertSeverity;

const score = (agentId: string, policyId: string, value: number | null): ICurrentScaScore => ({
  agentId,
  policyId,
  policyName: policyId,
  passed: 1,
  failed: 1,
  notApplicable: 0,
  total: 2,
  score: value,
  lastScanAt: new Date('2026-12-29T04:00:00Z'),
  checkedAt: new Date('2026-12-29T17:50:00Z'),
  scoreWeekAgo: null,
});

describe('GetAgentOverviewUseCase', () => {
  const manager = new FakeAgentManager();
  const countOpenByAgent = vi.fn<() => Promise<IAgentAlertCount[]>>();
  const countByAgent = vi.fn<ISecurityEventRepository['countByAgent']>();
  const findCurrent = vi.fn<(since: Date, weekAgo: Date) => Promise<ICurrentScaScore[]>>();
  const stored = new Map<string, string>();
  const set = vi.fn(async (key: string, value: unknown, _ttl: number) => {
    stored.set(key, JSON.stringify(value));
  });
  const cache = {
    get: async (key: string) => JSON.parse(stored.get(key) ?? 'null') as unknown,
    set,
  } as unknown as ICacheService;

  const run = () =>
    new GetAgentOverviewUseCase(
      manager,
      { countOpenByAgent } as unknown as IAlertRepository,
      { countByAgent } as unknown as ISecurityEventRepository,
      { save: vi.fn(), findCurrent, findHistory: vi.fn(), deleteCheckedBefore: vi.fn() },
      cache,
      { now: () => NOW },
    ).execute({ actor });

  beforeEach(() => {
    manager.reset();
    stored.clear();
    set.mockClear();
    hasPermission.mockReset().mockReturnValue(true);
    countOpenByAgent.mockReset().mockResolvedValue([]);
    countByAgent.mockReset().mockResolvedValue(new Map());
    findCurrent.mockReset().mockResolvedValue([]);
  });

  it('joins alerts, events and scores to their agent', async () => {
    const agent = makeAgent({ wazuhId: '001', name: 'web-01' });
    manager.agents = [agent, makeAgent({ wazuhId: '002', name: 'web-02' })];
    countOpenByAgent.mockResolvedValue([
      { agentId: '001', severity: HIGH, count: 2 },
      { agentId: '001', severity: LOW, count: 7 },
    ]);
    countByAgent.mockResolvedValue(new Map([['001', 42]]));
    findCurrent.mockResolvedValue([score('001', 'cis', 49)]);

    const { agents, generatedAt } = await run();
    expect(generatedAt).toEqual(NOW);
    expect(agents[0]).toEqual({
      wazuhId: '001',
      name: 'web-01',
      ip: agent.ip,
      osName: agent.osName,
      osPlatform: agent.osPlatform,
      status: 'active',
      lastKeepAliveAt: agent.lastKeepAliveAt,
      openAlerts: { low: 7, medium: 0, high: 2, critical: 0 },
      events24h: 42,
      sca: {
        score: 49,
        checkedAt: new Date('2026-12-29T17:50:00Z'),
        policies: [
          {
            policyId: 'cis',
            policyName: 'cis',
            passed: 1,
            failed: 1,
            notApplicable: 0,
            total: 2,
            score: 49,
            lastScanAt: new Date('2026-12-29T04:00:00Z'),
            scoreWeekAgo: null,
          },
        ],
      },
    });
    // Nothing known about it: zeros, and no score rather than 0.
    expect(agents[1]).toMatchObject({
      openAlerts: { low: 0, medium: 0, high: 0, critical: 0 },
      events24h: 0,
      sca: null,
    });
  });

  it('counts alerts of no listed agent apart, and in the total', async () => {
    manager.agents = [makeAgent({ wazuhId: '001' })];
    countOpenByAgent.mockResolvedValue([
      { agentId: '001', severity: LOW, count: 1 },
      { agentId: '000', severity: LOW, count: 20 },
      { agentId: '008', severity: HIGH, count: 3 },
      { agentId: null, severity: CRITICAL, count: 4 },
    ]);
    expect(await run()).toMatchObject({
      openAlerts: { low: 21, medium: 0, high: 3, critical: 4 },
      otherOpenAlerts: 27,
      agents: [{ openAlerts: { low: 1, medium: 0, high: 0, critical: 0 } }],
    });
  });

  it.each([
    ['the lowest', [80, 31, 60], 31],
    ['the lowest of those that have one', [null, 60], 60],
    ['a real 0', [0, 60], 0],
    ['none when no policy has one', [null, null], null],
  ])('gives an agent %s score', async (_, values, expected) => {
    manager.agents = [makeAgent({ wazuhId: '001' })];
    findCurrent.mockResolvedValue(values.map((v, i) => score('001', `p${i}`, v)));
    const { agents } = await run();
    expect(agents[0]?.sca?.score).toBe(expected);
    expect(agents[0]?.sca?.policies).toHaveLength(values.length);
  });

  it('asks for scores checked in the last 2 hours and events of the last 24', async () => {
    await run();
    expect(findCurrent).toHaveBeenCalledWith(
      new Date('2026-12-29T16:00:00Z'),
      new Date('2026-12-22T18:00:00Z'),
    );
    expect(countByAgent).toHaveBeenCalledWith(new Date('2026-12-28T18:00:00Z'));
  });

  it('puts the agents that need attention first', async () => {
    const { ACTIVE, DISCONNECTED } = AgentStatus;
    manager.agents = [
      makeAgent({ wazuhId: '001', name: 'b-quiet', status: ACTIVE }),
      makeAgent({ wazuhId: '002', name: 'a-quiet', status: ACTIVE }),
      makeAgent({ wazuhId: '003', name: 'z-offline', status: DISCONNECTED }),
      makeAgent({ wazuhId: '004', name: 'many-high', status: ACTIVE }),
      makeAgent({ wazuhId: '005', name: 'one-critical', status: ACTIVE }),
      makeAgent({ wazuhId: '006', name: 'many-low', status: ACTIVE }),
    ];
    countOpenByAgent.mockResolvedValue([
      { agentId: '004', severity: HIGH, count: 50 },
      { agentId: '005', severity: CRITICAL, count: 1 },
      { agentId: '006', severity: LOW, count: 900 },
    ]);
    expect((await run()).agents.map((a) => a.name)).toEqual([
      'one-critical',
      'many-high',
      'z-offline',
      'a-quiet',
      'b-quiet',
      'many-low',
    ]);
  });

  it('then orders by medium alerts, and by the lowest score, those without one last', async () => {
    manager.agents = [
      'a-none',
      'b-good',
      'c-bad',
      'd-zero',
      'e-medium',
      'f-more-medium',
      'z-offline',
    ].map((name, i) =>
      makeAgent({
        wazuhId: `00${i + 1}`,
        name,
        status: name === 'z-offline' ? AgentStatus.DISCONNECTED : AgentStatus.ACTIVE,
      }),
    );
    countOpenByAgent.mockResolvedValue([
      { agentId: '005', severity: MEDIUM, count: 1 },
      { agentId: '006', severity: MEDIUM, count: 22 },
    ]);
    findCurrent.mockResolvedValue([
      score('002', 'cis', 90),
      score('003', 'cis', 95),
      score('003', 'other', 28),
      score('004', 'cis', 0),
      score('005', 'cis', 100),
    ]);
    expect((await run()).agents.map((a) => a.name)).toEqual([
      'z-offline',
      'f-more-medium',
      'e-medium',
      'd-zero',
      'c-bad',
      'b-good',
      'a-none',
    ]);
  });

  it('counts the agents by status, and says when the list is full', async () => {
    const statuses = [
      AgentStatus.ACTIVE,
      AgentStatus.ACTIVE,
      AgentStatus.DISCONNECTED,
      AgentStatus.PENDING,
      AgentStatus.NEVER_CONNECTED,
    ];
    manager.agents = statuses.map((status, i) => makeAgent({ wazuhId: String(i), status }));
    expect(await run()).toMatchObject({
      status: { active: 2, disconnected: 1, pending: 1, neverConnected: 1 },
      listFull: false,
    });
    manager.agents = Array.from({ length: 500 }, (_, i) => makeAgent({ wazuhId: String(i) }));
    expect((await run()).listFull).toBe(true);
  });

  it('counts events once a minute, and everything else each time', async () => {
    manager.agents = [makeAgent({ wazuhId: '001' })];
    countByAgent.mockResolvedValue(new Map([['001', 42]]));
    await run();
    expect((await run()).agents[0]?.events24h).toBe(42);
    expect(countByAgent).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith('agent-overview:event-counts', [['001', 42]], 60);
    expect(countOpenByAgent).toHaveBeenCalledTimes(2);
    expect(findCurrent).toHaveBeenCalledTimes(2);
  });

  it('caches that there were no events, too', async () => {
    await run();
    await run();
    expect(countByAgent).toHaveBeenCalledTimes(1);
  });

  it.each([Permission.AGENTS_VIEW, Permission.ALERTS_VIEW])('needs %s', async (missing) => {
    hasPermission.mockImplementation((_, permission) => permission !== missing);
    await expect(run()).rejects.toMatchObject({ code: AppErrorCode.FORBIDDEN });
    expect(manager.calls).toEqual([]);
  });

  it("doesn't ask the database when Wazuh is down", async () => {
    manager.down = true;
    await expect(run()).rejects.toMatchObject({ code: AppErrorCode.AGENT_MANAGER_UNAVAILABLE });
    expect(countOpenByAgent).not.toHaveBeenCalled();
  });
});
