import type { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import type { RuleGroupBy, RuleSource, RuleType } from '../../../domain/enums/DetectionRule.ts';
import { microsOf } from '../../../domain/policies/micro-time.policy.ts';
import type { IRuleCondition, IRuleHit } from '../../../domain/types/detection-rule.types.ts';
import type {
  IDetectionRule,
  ILockedRule,
} from '../../../application/types/use-case/detection-rule.types.ts';
import type { IDetectionRuleRow, ILockedRuleRow, IRuleHitRow } from '../rows/detection-rule.row.ts';

export const toLockedRule = (r: ILockedRuleRow): ILockedRule => ({
  id: r.id,
  name: r.name,
  description: r.description,
  type: r.type as RuleType,
  source: r.source as RuleSource,
  // Checked by buildRuleWhere before use.
  conditions: r.conditions as IRuleCondition[],
  groupBy: r.group_by as RuleGroupBy,
  thresholdCount: r.threshold_count,
  windowMinutes: r.window_minutes,
  severity: r.severity as AlertSeverity,
  mitreIds: r.mitre_ids,
  lastError: r.last_error,
});

export const toRuleHit = (r: IRuleHitRow): IRuleHit => ({
  id: r.id,
  key: r.key,
  at: microsOf(r.at),
  agentId: r.agent_id,
  agentName: r.agent_name,
  location: r.location,
});

const author = (id: string | null, name: string | null) => (id ? { id, name: name ?? '' } : null);

export const toDetectionRule = (r: IDetectionRuleRow): IDetectionRule => ({
  ...toLockedRule(r),
  enabled: r.enabled,
  builtin: r.builtin,
  archivedAt: r.archived_at,
  version: r.version,
  lastFiredAt: r.last_fired_at,
  recentAlerts: r.recent_alerts,
  createdBy: author(r.created_by, r.created_by_name),
  updatedBy: author(r.updated_by, r.updated_by_name),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
