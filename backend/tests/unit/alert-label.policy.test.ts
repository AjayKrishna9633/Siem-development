import { describe, expect, it } from 'vitest';
import { alertRuleLabel, alertScope } from '../../src/domain/policies/alert-label.policy.ts';
import { normalizeEmail } from '../../src/domain/policies/credentials.policy.ts';

describe('alertRuleLabel', () => {
  it('names a SIEMple rule by its name', () => {
    expect(alertRuleLabel({ ruleId: '6f1c…', ruleName: 'SSH brute force' })).toBe(
      'SSH brute force',
    );
  });

  it('names a Wazuh rule by its id', () => {
    expect(alertRuleLabel({ ruleId: '5712', ruleName: null })).toBe('Rule 5712');
    expect(alertRuleLabel({ ruleId: '5712' })).toBe('Rule 5712');
  });
});

describe('alertScope', () => {
  it('prefers the agent name', () => {
    expect(alertScope({ agentId: '001', agentName: 'web-01', groupKey: '10.0.0.9' })).toBe(
      'on web-01',
    );
  });

  it('falls back to the agent id', () => {
    expect(alertScope({ agentId: '001', agentName: null, groupKey: null })).toBe('on 001');
  });

  it('uses the group key when no agent is involved', () => {
    expect(alertScope({ agentId: null, agentName: null, groupKey: '10.0.0.9' })).toBe(
      'for 10.0.0.9',
    );
  });

  it('says so when there is neither', () => {
    expect(alertScope({ agentId: null, agentName: null, groupKey: null })).toBe('on no agent');
  });
});

describe('normalizeEmail', () => {
  it('trims and lower-cases', () => {
    expect(normalizeEmail('  Ana.Lee@Example.COM ')).toBe('ana.lee@example.com');
  });
});
