import { describe, expect, it } from 'vitest';
import type { IRuleCondition } from '../types/rule.types.ts';
import { definitionOf, draftFromHunt, emptyDraft } from './form.ts';
import { newRulePath, ruleStartFrom } from './links.ts';

const LEVEL: IRuleCondition = { field: 'rule_level', op: 'gte', value: 5 };
const open = (path: string) => ruleStartFrom(new URLSearchParams(path.split('?')[1]));

describe('a hunt opened as a new rule', () => {
  it.each<[string, IRuleCondition]>([
    ['equals', { field: 'src_ip', op: 'equals', value: '203.0.113.7' }],
    ['in', { field: 'rule_id', op: 'in', value: ['5710', '5712'] }],
    ['not_in', { field: 'src_user', op: 'not_in', value: ['a, b', 'é"\'&=+%#', ' x'] }],
    ['contains', { field: 'rule_groups', op: 'contains', value: 'sshd' }],
    ['gte', LEVEL],
    ['lte', { field: 'rule_level', op: 'lte', value: 0 }],
    ['starts_with', { field: 'location', op: 'starts_with', value: 'C:\\Windows' }],
  ])('keeps its conditions: %s', (_, condition) => {
    const start = open(newRulePath([condition, LEVEL]));
    expect(start).toEqual({ conditions: [condition, LEVEL], text: null, incomplete: false });
    expect(definitionOf(draftFromHunt(start!.conditions)).conditions).toEqual([condition, LEVEL]);
  });

  it('carries the text, as it was typed', () => {
    expect(open(newRulePath([LEVEL], '50% & <b>more'))?.text).toBe('50% & <b>more');
  });

  it('says when a condition was left out', () => {
    const bad = { field: 'action', op: 'equals', value: 'x' } as const;
    expect(open(newRulePath([LEVEL, bad]))).toMatchObject({
      conditions: [LEVEL],
      incomplete: true,
    });
    expect(ruleStartFrom(new URLSearchParams('conditions=nonsense'))).toMatchObject({
      conditions: [],
      incomplete: true,
    });
  });

  it('is nothing without a hunt', () => {
    expect(ruleStartFrom(new URLSearchParams('rule=new'))).toBeNull();
  });
});

describe('the draft made from a hunt', () => {
  it('alerts on every match by agent, and is off', () => {
    const draft = draftFromHunt([LEVEL]);
    expect(draft).toMatchObject({ source: 'events', type: 'match', groupBy: 'agent_id' });
    expect(draft).toMatchObject({ enabled: false, name: '', mitreIds: [] });
    expect(definitionOf(draft)).toMatchObject({ thresholdCount: null, windowMinutes: null });
  });

  it('takes its techniques from the conditions, each once', () => {
    const technique = (value: string) => ({ field: 'mitre_ids', op: 'contains', value }) as const;
    const conditions = [technique('T1110.001'), LEVEL, technique('T1078'), technique('T1078')];
    expect(draftFromHunt(conditions).mitreIds).toEqual(['T1110.001', 'T1078']);
  });

  it('has an empty condition to fill in when none was left', () => {
    const [condition] = draftFromHunt([]).conditions;
    expect(condition).toMatchObject({ ...emptyDraft().conditions[0], key: expect.any(Number) });
  });
});
