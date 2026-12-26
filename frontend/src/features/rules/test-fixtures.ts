import type { IRule } from './types/rule.types.ts';

const BASE: IRule = {
  id: '5e1f0000-0000-4000-8000-000000000002',
  name: 'SSH password guessing',
  description: 'Repeated failed SSH logins from one address.',
  type: 'threshold',
  source: 'events',
  conditions: [{ field: 'rule_id', op: 'in', value: ['5710', '5712', '5716', '5760', '5763'] }],
  groupBy: 'src_ip',
  thresholdCount: 5,
  windowMinutes: 10,
  severity: 'high',
  mitreIds: ['T1110'],
  enabled: true,
  builtin: true,
  version: 0,
  failing: false,
  lastFiredAt: '2026-12-26T12:48:34.000Z',
  recentAlerts: 1,
  createdBy: null,
  updatedBy: null,
  archivedAt: null,
  createdAt: '2026-12-26T10:00:00.000Z',
  updatedAt: '2026-12-26T10:00:00.000Z',
};

export const SSH_RULE = BASE;

export const LOGIN_RULE: IRule = {
  ...BASE,
  id: '5e1f0000-0000-4000-8000-000000000001',
  name: 'SIEMple login guessing',
  source: 'audit',
  conditions: [{ field: 'action', op: 'equals', value: 'auth.login.failure' }],
  groupBy: 'ip_address',
  windowMinutes: 5,
};

export const ACCOUNT_RULE: IRule = {
  ...BASE,
  id: '5e1f0000-0000-4000-8000-000000000003',
  name: 'User account created or enabled',
  type: 'match',
  conditions: [{ field: 'rule_id', op: 'in', value: ['5902', '60109'] }],
  groupBy: 'agent_id',
  thresholdCount: null,
  windowMinutes: null,
  mitreIds: ['T1136', 'T1098'],
};

export const WINDOWS_RULE: IRule = {
  ...BASE,
  id: '5e1f0000-0000-4000-8000-000000000004',
  name: 'Windows password guessing',
  conditions: [{ field: 'rule_id', op: 'equals', value: '60122' }],
  enabled: false,
};

export const BUILTINS = [LOGIN_RULE, SSH_RULE, ACCOUNT_RULE, WINDOWS_RULE];

export const CUSTOM_RULE: IRule = {
  ...BASE,
  id: '7a000000-0000-4000-8000-000000000001',
  name: 'Sudo to root',
  conditions: [{ field: 'rule_id', op: 'in', value: ['5402', '5403'] }],
  groupBy: 'src_user',
  thresholdCount: 3,
  severity: 'medium',
  mitreIds: ['T1548.003'],
  builtin: false,
  version: 2,
  createdBy: { id: 'u1', name: 'tier2' },
  updatedBy: { id: 'u2', name: 'boss' },
};

export const CUSTOM_AUDIT_RULE: IRule = {
  ...CUSTOM_RULE,
  id: '7a000000-0000-4000-8000-000000000002',
  name: 'Denied requests',
  source: 'audit',
  conditions: [{ field: 'action', op: 'equals', value: 'access.denied' }],
  groupBy: 'ip_address',
};
