import { describe, expect, it, vi } from 'vitest';
import type { IAlertSettingsRepository } from '../../src/application/interfaces/repositories/alert-settings.repository.interface.ts';
import type { IRulePreviewRepository } from '../../src/application/interfaces/repositories/rule-preview.repository.interface.ts';
import { toRulePreviewDto } from '../../src/application/dtos/detection-rules/response/rule-preview-response.dto.ts';
import { PreviewDetectionRuleUseCase } from '../../src/application/use-cases/detection-rules/preview-detection-rule.usecase.ts';
import { AlertSeverity } from '../../src/domain/enums/AlertSeverity.ts';
import {
  RuleGroupBy,
  RuleOperator,
  RuleSource,
  RuleType,
} from '../../src/domain/enums/DetectionRule.ts';
import { UserRole } from '../../src/domain/enums/UserRole.ts';
import type { IRuleDefinition, IRuleHit } from '../../src/domain/types/detection-rule.types.ts';

const MINUTE = 60_000_000;
const START = Date.UTC(2026, 11, 20) * 1000;

const RULE: IRuleDefinition = {
  name: 'Blocked address',
  description: null,
  type: RuleType.MATCH,
  source: RuleSource.EVENTS,
  conditions: [{ field: 'rule_id', op: RuleOperator.EQUALS, value: '5712' }],
  groupBy: RuleGroupBy.SRC_IP,
  thresholdCount: null,
  windowMinutes: null,
  severity: AlertSeverity.HIGH,
  mitreIds: ['T1110'],
};
const hit = (id: number, key: string, minute: number): IRuleHit => ({
  id: String(id),
  key,
  at: START + minute * MINUTE,
  agentId: '001',
  agentName: 'host',
  location: 'journald',
});

const setup = (hits: IRuleHit[], partial = false) => {
  const recentMatches = vi.fn<IRulePreviewRepository['recentMatches']>().mockResolvedValue({
    hits,
    range: { source: RuleSource.EVENTS, after: '0', upTo: '99' },
    from: START,
    to: START + 100 * MINUTE,
    partial,
  });
  const settings = { get: () => Promise.resolve({ groupWindowMinutes: 15 }) };
  const useCase = new PreviewDetectionRuleUseCase(
    { recentMatches },
    settings as unknown as IAlertSettingsRepository,
  );
  return { useCase, recentMatches };
};
const admin = { userId: 'u', role: UserRole.ADMIN };
const tier2 = { userId: 'u', role: UserRole.T2_ANALYST };

describe('PreviewDetectionRuleUseCase', () => {
  it('counts the alerts, whatever order the matches come in', async () => {
    const { useCase } = setup([hit(4, 'a', 60), hit(3, 'b', 9), hit(2, 'a', 5), hit(1, 'a', 0)]);
    const preview = await useCase.execute({ actor: tier2, definition: RULE });
    expect(toRulePreviewDto(preview)).toEqual({
      alertCount: 3,
      eventCount: 4,
      partial: false,
      period: { from: '2026-12-20T00:00:00.000Z', to: '2026-12-20T01:40:00.000Z' },
      samples: [
        ['a', '01:00', '01:00', 1],
        ['b', '00:09', '00:09', 1],
        ['a', '00:00', '00:05', 2],
      ].map(([groupKey, first, last, eventCount]) => ({
        groupKey,
        firstSeen: `2026-12-20T${first}:00.000Z`,
        lastSeen: `2026-12-20T${last}:00.000Z`,
        eventCount,
      })),
    });
  });

  it('says so when it only saw the newest matches', async () => {
    const { useCase } = setup([hit(1, 'a', 0)], true);
    expect(await useCase.execute({ actor: tier2, definition: RULE })).toMatchObject({
      partial: true,
    });
  });

  it('reads nothing for someone who may not, or for a rule that is not valid', async () => {
    const { useCase, recentMatches } = setup([]);
    const audit: IRuleDefinition = {
      ...RULE,
      source: RuleSource.AUDIT,
      groupBy: RuleGroupBy.IP_ADDRESS,
      conditions: [{ field: 'action', op: RuleOperator.EQUALS, value: 'access.denied' }],
    };
    const tier1 = { userId: 'u', role: UserRole.T1_ANALYST };
    await expect(useCase.execute({ actor: tier1, definition: RULE })).rejects.toThrow();
    await expect(useCase.execute({ actor: tier2, definition: audit })).rejects.toThrow();
    await expect(
      useCase.execute({ actor: admin, definition: { ...RULE, name: '' } }),
    ).rejects.toThrow();
    expect(recentMatches).not.toHaveBeenCalled();
    await useCase.execute({ actor: admin, definition: audit });
    expect(recentMatches).toHaveBeenCalledOnce();
  });
});
