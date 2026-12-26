import type { IRuleAuthor, IRuleView } from '../../../types/use-case/detection-rule.types.ts';
import type { IRuleCondition } from '../../../../domain/types/detection-rule.types.ts';
import { iso, isoOrNull } from '../../dates.ts';

export interface IDetectionRuleDto {
  id: string;
  name: string;
  description: string | null;
  type: string;
  source: string;
  conditions: IRuleCondition[];
  groupBy: string;
  thresholdCount: number | null;
  windowMinutes: number | null;
  severity: string;
  mitreIds: string[];
  enabled: boolean;
  builtin: boolean;
  version: number;
  // The rule is on, but its last run failed.
  failing: boolean;
  // Why, for people who may edit rules; left out for everyone else.
  lastError?: string | null;
  lastFiredAt: string | null;
  recentAlerts: number;
  createdBy: IRuleAuthor | null;
  updatedBy: IRuleAuthor | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const toDetectionRuleDto = ({ rule, showError }: IRuleView): IDetectionRuleDto => ({
  id: rule.id,
  name: rule.name,
  description: rule.description,
  type: rule.type,
  source: rule.source,
  conditions: rule.conditions.map(({ field, op, value }) => ({ field, op, value })),
  groupBy: rule.groupBy,
  thresholdCount: rule.thresholdCount,
  windowMinutes: rule.windowMinutes,
  severity: rule.severity,
  mitreIds: rule.mitreIds,
  enabled: rule.enabled,
  builtin: rule.builtin,
  version: rule.version,
  failing: rule.enabled && rule.lastError !== null,
  ...(showError ? { lastError: rule.lastError } : {}),
  lastFiredAt: isoOrNull(rule.lastFiredAt),
  recentAlerts: rule.recentAlerts,
  createdBy: rule.createdBy,
  updatedBy: rule.updatedBy,
  archivedAt: isoOrNull(rule.archivedAt),
  createdAt: iso(rule.createdAt),
  updatedAt: iso(rule.updatedAt),
});
