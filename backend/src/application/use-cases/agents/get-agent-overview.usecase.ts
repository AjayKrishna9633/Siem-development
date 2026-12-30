import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import { AgentStatus } from '../../../domain/enums/AgentStatus.ts';
import { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import type { ICurrentScaScore } from '../../../domain/types/agent-sca.types.ts';
import type { IAlertRepository } from '../../interfaces/repositories/alert.repository.interface.ts';
import type { IScaScoreRepository } from '../../interfaces/repositories/sca-score.repository.interface.ts';
import type { ISecurityEventRepository } from '../../interfaces/repositories/security-event.repository.interface.ts';
import {
  AGENT_LIST_LIMIT,
  type IAgentManager,
} from '../../interfaces/services/agent-manager.interface.ts';
import type { CacheKey, ICacheService } from '../../interfaces/services/cache.service.interface.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { IGetAgentOverviewUseCase } from '../../interfaces/use-cases/agent-overview.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type {
  AlertCounts,
  IAgentOverview,
  IAgentOverviewRow,
  IAgentOverviewSca,
} from '../../types/use-case/agent-overview.types.ts';
import { assertPermission } from '../shared/access.ts';

const HOUR_MS = 60 * 60_000;
// Several missed runs of the 15-minute score job, so a restart doesn't blank the scores.
export const SCA_SCORE_MAX_AGE_MS = 2 * HOUR_MS;

// The one slow query: it reads every event of the last 24 hours. Everyone shares its answer.
export const EVENT_COUNTS_CACHE_KEY: CacheKey = 'agent-overview:event-counts';
export const EVENT_COUNTS_TTL_SECONDS = 60;

const noAlerts = (): AlertCounts => ({
  [AlertSeverity.LOW]: 0,
  [AlertSeverity.MEDIUM]: 0,
  [AlertSeverity.HIGH]: 0,
  [AlertSeverity.CRITICAL]: 0,
});

const scaByAgent = (scores: readonly ICurrentScaScore[]): Map<string, IAgentOverviewSca> => {
  const agents = new Map<string, IAgentOverviewSca>();
  for (const { agentId, checkedAt, ...policy } of scores) {
    const sca = agents.get(agentId) ?? { score: null, checkedAt, policies: [] };
    sca.policies.push(policy);
    if (policy.score !== null) sca.score = Math.min(sca.score ?? policy.score, policy.score);
    agents.set(agentId, sca);
  }
  return agents;
};

const isDisconnected = (row: IAgentOverviewRow): number =>
  row.status === AgentStatus.DISCONNECTED ? 1 : 0;

// Scores end at 100, so an agent without one comes after those that have one.
const scoreForOrder = (row: IAgentOverviewRow): number => row.sca?.score ?? 101;

const byAttention = (a: IAgentOverviewRow, b: IAgentOverviewRow): number =>
  b.openAlerts.critical - a.openAlerts.critical ||
  b.openAlerts.high - a.openAlerts.high ||
  isDisconnected(b) - isDisconnected(a) ||
  b.openAlerts.medium - a.openAlerts.medium ||
  scoreForOrder(a) - scoreForOrder(b) ||
  a.name.localeCompare(b.name);

// For the dashboard: every agent in one answer, for one call to Wazuh.
@injectable()
export class GetAgentOverviewUseCase implements IGetAgentOverviewUseCase {
  constructor(
    @inject(TYPES.AgentManager) private readonly _manager: IAgentManager,
    @inject(TYPES.AlertRepository) private readonly _alerts: IAlertRepository,
    @inject(TYPES.SecurityEventRepository) private readonly _events: ISecurityEventRepository,
    @inject(TYPES.ScaScoreRepository) private readonly _scores: IScaScoreRepository,
    @inject(TYPES.CacheService) private readonly _cache: ICacheService,
    @inject(TYPES.Clock) private readonly _clock: IClock,
  ) {}

  async execute({ actor }: { actor: IActor }): Promise<IAgentOverview> {
    assertPermission(actor, Permission.AGENTS_VIEW);
    assertPermission(actor, Permission.ALERTS_VIEW);
    const now = this._clock.now();
    // First and alone: without Wazuh there is no answer, so the database isn't asked.
    const agents = await this._manager.listAgents();
    const [alertCounts, events, scores] = await Promise.all([
      this._alerts.countOpenByAgent(),
      this.eventCounts(now),
      this._scores.findCurrent(
        new Date(now.getTime() - SCA_SCORE_MAX_AGE_MS),
        new Date(now.getTime() - 7 * 24 * HOUR_MS),
      ),
    ]);

    const sca = scaByAgent(scores);
    const rows = new Map(
      agents.map((a): [string, IAgentOverviewRow] => [
        a.wazuhId,
        {
          wazuhId: a.wazuhId,
          name: a.name,
          ip: a.ip,
          osName: a.osName,
          osPlatform: a.osPlatform,
          status: a.status,
          lastKeepAliveAt: a.lastKeepAliveAt,
          openAlerts: noAlerts(),
          events24h: events.get(a.wazuhId) ?? 0,
          sca: sca.get(a.wazuhId) ?? null,
        },
      ]),
    );

    const openAlerts = noAlerts();
    let otherOpenAlerts = 0;
    for (const { agentId, severity, count } of alertCounts) {
      openAlerts[severity] += count;
      const row = agentId === null ? undefined : rows.get(agentId);
      if (row) row.openAlerts[severity] += count;
      else otherOpenAlerts += count;
    }

    const withStatus = (status: AgentStatus) => agents.filter((a) => a.status === status).length;
    return {
      generatedAt: now,
      status: {
        active: withStatus(AgentStatus.ACTIVE),
        disconnected: withStatus(AgentStatus.DISCONNECTED),
        pending: withStatus(AgentStatus.PENDING),
        neverConnected: withStatus(AgentStatus.NEVER_CONNECTED),
      },
      openAlerts,
      otherOpenAlerts,
      listFull: agents.length >= AGENT_LIST_LIMIT,
      agents: [...rows.values()].sort(byAttention),
    };
  }

  // Cached as pairs: the cache stores JSON, which turns a Map into {}.
  private async eventCounts(now: Date): Promise<Map<string, number>> {
    const cached = await this._cache.get<[string, number][]>(EVENT_COUNTS_CACHE_KEY);
    if (cached) return new Map(cached);
    const counts = await this._events.countByAgent(new Date(now.getTime() - 24 * HOUR_MS));
    await this._cache.set(EVENT_COUNTS_CACHE_KEY, [...counts], EVENT_COUNTS_TTL_SECONDS);
    return counts;
  }
}
