import { describe, expect, it } from 'vitest';
import { ACCOUNT_RULE, LOGIN_RULE, SSH_RULE, WINDOWS_RULE } from '../test-fixtures.ts';
import type { IRuleCondition } from '../types/rule.types.ts';
import { conditionText, ruleSentence, ruleShortForm } from './sentence.ts';

describe('ruleSentence', () => {
  it('describes the four built-in rules', () => {
    expect(ruleSentence(SSH_RULE)).toBe(
      'Raise a high alert when 5 events whose Wazuh rule is 5710, 5712, 5716, 5760 or 5763 come ' +
        'from the same source IP within 10 minutes. Events with no source IP are ignored.',
    );
    expect(ruleSentence(LOGIN_RULE)).toBe(
      'Raise a high alert when 5 audit log entries whose action is Failed sign-in come from the ' +
        'same IP address within 5 minutes. Audit log entries with no IP address are ignored.',
    );
    expect(ruleSentence(ACCOUNT_RULE)).toBe(
      'Raise a high alert for every event whose Wazuh rule is 5902 or 60109, grouped by agent: ' +
        'repeats close together join one alert.',
    );
    expect(ruleSentence(WINDOWS_RULE)).toContain('whose Wazuh rule is 60122 come from');
  });

  it('joins conditions with and, and says one minute', () => {
    const conditions: IRuleCondition[] = [
      { field: 'rule_level', op: 'gte', value: 7 },
      { field: 'agent_id', op: 'equals', value: '003' },
    ];
    expect(
      ruleSentence({ ...SSH_RULE, conditions, groupBy: 'dst_user', windowMinutes: 1 }),
    ).toContain(
      'whose Wazuh level is at least 7 and whose agent ID is 003 have the same target user within 1 minute.',
    );
  });

  it('leaves a gap for what is missing', () => {
    expect(
      ruleSentence({
        ...SSH_RULE,
        conditions: [{ field: 'rule_id', op: 'equals', value: '' }],
        thresholdCount: Number.NaN,
        windowMinutes: null,
      }),
    ).toContain(
      'when … events whose Wazuh rule is … come from the same source IP within … minutes',
    );
  });
});

describe('conditionText', () => {
  it.each<[IRuleCondition, string]>([
    [{ field: 'src_ip', op: 'equals', value: '::1' }, 'source IP is ::1'],
    [{ field: 'src_user', op: 'in', value: ['a', 'b'] }, 'source user is a or b'],
    [
      { field: 'src_ip', op: 'not_in', value: ['1.2.3.4'] },
      'source IP is not 1.2.3.4, or is missing',
    ],
    [{ field: 'mitre_ids', op: 'contains', value: 'T1110' }, 'MITRE techniques include T1110'],
    [{ field: 'rule_level', op: 'gte', value: 7 }, 'Wazuh level is at least 7'],
    [{ field: 'rule_level', op: 'lte', value: 0 }, 'Wazuh level is at most 0'],
    [{ field: 'location', op: 'starts_with', value: '/var' }, 'log location starts with /var'],
    [{ field: 'later_field', op: 'equals', value: 'x' }, 'later_field'],
  ])('%j', (condition, text) => {
    expect(conditionText('events', condition)).toBe(text);
  });
});

it('ruleShortForm fits a table cell', () => {
  expect(ruleShortForm(SSH_RULE)).toBe('5 in 10 min, by source IP');
  expect(ruleShortForm(ACCOUNT_RULE)).toBe('Every match, by agent');
});
