import type { AlertSeverity } from '../enums/AlertSeverity.ts';
import type { RuleGroupBy, RuleOperator, RuleSource, RuleType } from '../enums/DetectionRule.ts';

export type RuleConditionValue = string | number | string[];

export interface IRuleCondition {
  field: string;
  op: RuleOperator;
  value: RuleConditionValue;
}

// The part of a rule people write.
export interface IRuleDefinition {
  name: string;
  description: string | null;
  type: RuleType;
  source: RuleSource;
  // All must hold.
  conditions: IRuleCondition[];
  groupBy: RuleGroupBy;
  // Both null for match rules.
  thresholdCount: number | null;
  windowMinutes: number | null;
  severity: AlertSeverity;
  mitreIds: string[];
}

export interface IRuleProblem {
  path: (string | number)[];
  message: string;
}

// How a field may be used in a condition. The list of fields is a whitelist: anything else is
// refused, so nothing people type is ever part of the SQL.
export interface IRuleField {
  kind: 'text' | 'list' | 'level';
  operators: readonly RuleOperator[];
  // What each value must look like, where the field has a fixed form.
  pattern?: RegExp;
  values?: readonly string[];
}

// A matching event or audit row. Times are microseconds since 1970 and never pass through a JS
// Date, which would drop the last three digits.
export interface IRuleHit {
  id: string;
  key: string;
  at: number;
  // Null for audit rows.
  agentId: string | null;
  agentName: string | null;
  // The log it was read from; empty for audit rows.
  location: string;
}

export interface IHitSpan {
  first: number;
  last: number;
}
