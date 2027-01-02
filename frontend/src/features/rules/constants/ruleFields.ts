import { ACTION_LABELS, OUTCOME_LABELS } from '@/features/audit/constants/actionLabels.ts';
import type { RuleGroupBy, RuleOperator, RuleSource, RuleType } from '../types/rule.types.ts';

// A copy of the server's limits and field table (backend domain/constants/detection-rules.ts). The
// server checks every rule again, so a difference shows up as its error, never as a bad rule.
export const RULE_LIMITS = {
  RULES: 100,
  NAME: 120,
  DESCRIPTION: 500,
  CONDITIONS: 5,
  THRESHOLD_MIN: 2,
  THRESHOLD_MAX: 1000,
  WINDOW_MIN: 1,
  WINDOW_MAX: 1440,
  LEVEL_MAX: 16,
} as const;

export interface IRuleFieldSpec {
  label: string;
  operators: readonly RuleOperator[];
  // Set when only known values are allowed.
  options?: Readonly<Record<string, string>>;
  numeric?: boolean;
  // Values never hold a space or comma, so pasted lists can be split on them.
  splits?: boolean;
  // "whose rule groups include": reads as several things.
  plural?: boolean;
  placeholder?: string;
}

const TEXT = ['equals', 'in', 'not_in'] as const;

export const MITRE_FIELD = 'mitre_ids';

export const RULE_FIELDS: Readonly<Record<RuleSource, Readonly<Record<string, IRuleFieldSpec>>>> = {
  events: {
    rule_id: { label: 'Wazuh rule', operators: TEXT, splits: true, placeholder: '5710' },
    rule_level: { label: 'Wazuh level', operators: ['gte', 'lte', 'equals'], numeric: true },
    rule_groups: {
      label: 'rule groups',
      operators: ['contains'],
      plural: true,
      placeholder: 'authentication_failed',
    },
    [MITRE_FIELD]: {
      label: 'MITRE techniques',
      operators: ['contains'],
      plural: true,
      placeholder: 'T1110.001',
    },
    agent_id: { label: 'agent ID', operators: TEXT, splits: true, placeholder: '001' },
    src_ip: { label: 'source IP', operators: TEXT, splits: true, placeholder: '203.0.113.7' },
    src_user: { label: 'source user', operators: TEXT },
    dst_user: { label: 'target user', operators: TEXT },
    location: {
      label: 'log location',
      operators: [...TEXT, 'starts_with'],
      placeholder: '/var/log/auth.log',
    },
  },
  audit: {
    action: { label: 'action', operators: TEXT, options: ACTION_LABELS },
    outcome: { label: 'outcome', operators: TEXT, options: OUTCOME_LABELS },
    ip_address: { label: 'IP address', operators: TEXT, splits: true, placeholder: '203.0.113.7' },
    target_type: {
      label: 'target',
      operators: TEXT,
      options: {
        user: 'User',
        system_settings: 'System settings',
        agent: 'Agent',
        agent_group: 'Agent group',
        alert: 'Alert',
        alert_settings: 'Alert settings',
        detection_rule: 'Detection rule',
        saved_hunt: 'Saved hunt',
      },
    },
  },
};

export const OPERATOR_LABELS: Readonly<Record<RuleOperator, string>> = {
  equals: 'is',
  in: 'is one of',
  not_in: 'is not one of',
  contains: 'include',
  gte: 'is at least',
  lte: 'is at most',
  starts_with: 'starts with',
};

export const TYPE_LABELS: Readonly<Record<RuleType, string>> = {
  threshold: 'A number of matches within a time',
  match: 'Every match',
};

export const SOURCE_LABELS: Readonly<Record<RuleSource, string>> = {
  events: 'Wazuh events',
  audit: "SIEMple's audit log",
};

export const GROUP_LABELS: Readonly<Record<RuleGroupBy, string>> = {
  src_ip: 'source IP',
  src_user: 'source user',
  dst_user: 'target user',
  agent_id: 'agent',
  ip_address: 'IP address',
};

export const GROUPS_BY_SOURCE: Readonly<Record<RuleSource, readonly RuleGroupBy[]>> = {
  events: ['src_ip', 'src_user', 'dst_user', 'agent_id'],
  audit: ['ip_address'],
};

export const isList = (op: RuleOperator): boolean => op === 'in' || op === 'not_in';

export const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
