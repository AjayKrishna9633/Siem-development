import type { IActor } from './actor.types.ts';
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

// A rule as the API reads it. The engine's cursor isn't part of it.
export interface IDetectionRule extends IStoredRule {
  enabled: boolean;
  builtin: boolean;
  archivedAt: Date | null;
  version: number;
  // For people who may edit rules only: it can hold a database message.
  lastError: string | null;
  lastFiredAt: Date | null;
  // Alerts raised in the last 24 hours.
  recentAlerts: number;
  createdBy: IRuleAuthor | null;
  updatedBy: IRuleAuthor | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IRuleAuthor {
  id: string;
  name: string;
}

export type RuleChange =
  | { kind: 'edit'; definition: IRuleDefinition }
  | { kind: 'enable' }
  | { kind: 'disable' }
  | { kind: 'archive' };

export interface IRuleView {
  rule: IDetectionRule;
  // Whether to show why a rule fails, not only that it does.
  showError: boolean;
}

export interface IRuleIdInput {
  actor: IActor;
  id: string;
}

export interface IRuleVersionInput extends IRuleIdInput {
  version: number;
}

export interface ICreateRuleInput {
  actor: IActor;
  definition: IRuleDefinition;
  enabled: boolean;
}

export interface IPreviewRuleInput {
  actor: IActor;
  definition: IRuleDefinition;
}

export interface IRulePreviewLimits {
  DAYS: number;
  MAX_MATCHES: number;
  STATEMENT_TIMEOUT_MS: number;
}

export interface IRulePreviewMatches {
  hits: IRuleHit[];
  range: RuleRange;
  // The period the matches are from, in microseconds. Shorter than asked when fewer days are
  // stored, or when partial.
  from: number;
  to: number;
  // There were more matches than the cap; these are the newest.
  partial: boolean;
}

export interface IRulePreviewAlert {
  groupKey: string;
  firstSeen: number;
  lastSeen: number;
  eventCount: number;
}

export interface IRulePreview {
  alertCount: number;
  eventCount: number;
  partial: boolean;
  from: number;
  to: number;
  samples: IRulePreviewAlert[];
}

export interface IUpdateRuleInput extends IRuleVersionInput {
  definition: IRuleDefinition;
}

export interface ITechniqueCoverage {
  // A main technique, under the id in use now. Rules for its sub-techniques count too.
  id: string;
  // SIEMple's own rules, on or off.
  rules: { id: string; name: string; enabled: boolean }[];
  // How many of Wazuh's rules reach the alert level, and how many are only recorded as events.
  // Null when Wazuh didn't answer.
  wazuh: { alerting: number; eventsOnly: number } | null;
}

export interface IRuleCoverage {
  // From Settings → Alerts: Wazuh rules at or above it raise alerts.
  alertLevel: number;
  wazuhAvailable: boolean;
  techniques: ITechniqueCoverage[];
}
