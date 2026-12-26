import type { RuleSource } from '../../../domain/enums/DetectionRule.ts';
import type {
  IHitSpan,
  IRuleDefinition,
  IRuleHit,
} from '../../../domain/types/detection-rule.types.ts';

export interface IAuditRuleCursor {
  // Microsecond text.
  at: string;
  id: string;
}

// New rows for a rule to judge: past `after`, up to and including `upTo`. Nothing past `upTo` is
// read, not even when looking back, or a row could be counted now and again on the next run.
export type RuleRange =
  | { source: RuleSource.EVENTS; after: string; upTo: string }
  | { source: RuleSource.AUDIT; after: IAuditRuleCursor; upTo: IAuditRuleCursor };

export interface IStoredRule extends IRuleDefinition {
  id: string;
}

export interface ILockedRule extends IStoredRule {
  lastError: string | null;
}

export interface IRuleOpenAlert extends IHitSpan {
  id: string;
  key: string;
  // Null once events of several agents are in it, and for audit rules.
  agentId: string | null;
}

// What a rule wants done for one group key.
export interface IRuleOutcome {
  key: string;
  extend: { alert: IRuleOpenAlert; hits: IRuleHit[] }[];
  create: IRuleHit[][];
}

export interface IDetectionRulesResult {
  rules: number;
  failed: number;
  alertsCreated: number;
  alertsUpdated: number;
  notificationsQueued: number;
}
