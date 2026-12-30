import { AuditAction, AuditTargetType } from '../enums/AuditAction.ts';
import { AuditOutcome } from '../enums/AuditOutcome.ts';
import { RuleGroupBy, RuleOperator, RuleSource } from '../enums/DetectionRule.ts';
import type { IRuleField } from '../types/detection-rule.types.ts';
import { MITRE_TECHNIQUE_ID, WAZUH_AGENT_ID, WAZUH_RULE_GROUP, WAZUH_RULE_ID } from './events.ts';

export const RULE_LIMITS = {
  // Not archived. Every enabled one runs queries every few seconds.
  RULES: 100,
  NAME: 120,
  DESCRIPTION: 500,
  CONDITIONS: 5,
  VALUES: 50,
  VALUE_LENGTH: 255,
  MITRE_IDS: 10,
  THRESHOLD_MIN: 2,
  THRESHOLD_MAX: 1000,
  WINDOW_MIN: 1,
  WINDOW_MAX: 1440,
  LEVEL_MAX: 16,
} as const;

export const RULE_ENGINE = {
  // Event ids, or audit rows, read per batch.
  BATCH_SPAN: 5_000,
  // Batches a rule may take in one tick, so one that is behind doesn't hold up the others.
  MAX_BATCHES: 10,
  // Newest matching events loaded per group key when looking back over a window.
  LOOKBACK_PER_KEY: 5_000,
  // Audit rows are read this late, so one still being committed isn't passed over.
  AUDIT_DELAY_SECONDS: 10,
  STATEMENT_TIMEOUT_MS: 10_000,
  ERROR_LENGTH: 500,
} as const;

// Trying out a rule on stored rows.
export const RULE_PREVIEW = {
  DAYS: 7,
  // Working out the alerts holds up every other request: about 45 ms for this many matches.
  MAX_MATCHES: 50_000,
  SAMPLES: 5,
  STATEMENT_TIMEOUT_MS: 5_000,
} as const;

const { EQUALS, IN, NOT_IN, CONTAINS, GTE, LTE, STARTS_WITH } = RuleOperator;
const TEXT = [EQUALS, IN, NOT_IN] as const;

// Values are compared exactly. So mitre_ids contains T1110 doesn't match an event tagged T1110.001,
// as Wazuh tags its sshd rules.
export const RULE_FIELDS: Readonly<Record<RuleSource, ReadonlyMap<string, IRuleField>>> = {
  [RuleSource.EVENTS]: new Map<string, IRuleField>([
    ['rule_id', { kind: 'text', operators: TEXT, pattern: WAZUH_RULE_ID }],
    ['rule_level', { kind: 'level', operators: [EQUALS, GTE, LTE] }],
    ['rule_groups', { kind: 'list', operators: [CONTAINS], pattern: WAZUH_RULE_GROUP }],
    ['mitre_ids', { kind: 'list', operators: [CONTAINS], pattern: MITRE_TECHNIQUE_ID }],
    ['agent_id', { kind: 'text', operators: TEXT, pattern: WAZUH_AGENT_ID }],
    ['src_ip', { kind: 'text', operators: TEXT }],
    ['src_user', { kind: 'text', operators: TEXT }],
    ['dst_user', { kind: 'text', operators: TEXT }],
    ['location', { kind: 'text', operators: [...TEXT, STARTS_WITH] }],
  ]),
  [RuleSource.AUDIT]: new Map<string, IRuleField>([
    ['action', { kind: 'text', operators: TEXT, values: Object.values(AuditAction) }],
    ['outcome', { kind: 'text', operators: TEXT, values: Object.values(AuditOutcome) }],
    ['ip_address', { kind: 'text', operators: TEXT }],
    ['target_type', { kind: 'text', operators: TEXT, values: Object.values(AuditTargetType) }],
  ]),
};

export const RULE_GROUP_BY: Readonly<Record<RuleSource, readonly RuleGroupBy[]>> = {
  [RuleSource.EVENTS]: [
    RuleGroupBy.SRC_IP,
    RuleGroupBy.SRC_USER,
    RuleGroupBy.DST_USER,
    RuleGroupBy.AGENT_ID,
  ],
  [RuleSource.AUDIT]: [RuleGroupBy.IP_ADDRESS],
};
