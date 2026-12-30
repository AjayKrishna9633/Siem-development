import type { Severity } from '@/lib/severity.ts';

export type RuleType = 'match' | 'threshold';
export type RuleSource = 'events' | 'audit';
export type RuleGroupBy = 'src_ip' | 'src_user' | 'dst_user' | 'agent_id' | 'ip_address';
export type RuleOperator = 'equals' | 'in' | 'not_in' | 'contains' | 'gte' | 'lte' | 'starts_with';

export interface IRuleCondition {
  field: string;
  op: RuleOperator;
  value: string | number | string[];
}

export interface IRuleDefinition {
  name: string;
  description: string | null;
  type: RuleType;
  source: RuleSource;
  conditions: IRuleCondition[];
  groupBy: RuleGroupBy;
  thresholdCount: number | null;
  windowMinutes: number | null;
  severity: Severity;
  mitreIds: string[];
}

// What a rule would have raised lately.
export interface IRulePreview {
  alertCount: number;
  // When partial, only those that were checked.
  eventCount: number;
  partial: boolean;
  period: { from: string; to: string };
  samples: { groupKey: string; firstSeen: string; lastSeen: string; eventCount: number }[];
}

interface IRuleAuthor {
  id: string;
  name: string;
}

export interface IRule extends IRuleDefinition {
  id: string;
  enabled: boolean;
  builtin: boolean;
  version: number;
  failing: boolean;
  // Left out for people who can't edit rules.
  lastError?: string | null;
  lastFiredAt: string | null;
  // Alerts raised in the last 24 hours.
  recentAlerts: number;
  createdBy: IRuleAuthor | null;
  updatedBy: IRuleAuthor | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
