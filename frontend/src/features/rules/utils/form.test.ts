import { describe, expect, it } from 'vitest';
import { AxiosError, type AxiosResponse } from 'axios';
import { CUSTOM_RULE } from '../test-fixtures.ts';
import type { IRule } from '../types/rule.types.ts';
import { MITRE_TECHNIQUES } from '../constants/mitreTechniques.ts';
import { fieldErrorsFrom } from './errors.ts';
import {
  definitionOf,
  differences,
  draftErrors,
  draftOf,
  emptyDraft,
  isSameDraft,
  withField,
  withOperator,
  withSource,
  withoutErrors,
} from './form.ts';

describe('rule drafts', () => {
  it('turn a rule into inputs and back without changing it', () => {
    const { name, description, type, source, conditions, groupBy } = CUSTOM_RULE;
    const { thresholdCount, windowMinutes, severity, mitreIds } = CUSTOM_RULE;
    expect(definitionOf(draftOf(CUSTOM_RULE))).toEqual({
      name,
      description,
      type,
      source,
      conditions,
      groupBy,
      thresholdCount,
      windowMinutes,
      severity,
      mitreIds,
    });
    expect(isSameDraft(draftOf(CUSTOM_RULE), draftOf(CUSTOM_RULE))).toBe(true);
  });

  it('send a level as a number, and no count or window for a match rule', () => {
    const draft = emptyDraft();
    const [condition] = draft.conditions;
    const level = { ...withField(condition!, 'events', 'rule_level'), value: '7' };
    expect(definitionOf({ ...draft, type: 'match', conditions: [level] })).toMatchObject({
      conditions: [{ field: 'rule_level', op: 'gte', value: 7 }],
      thresholdCount: null,
      windowMinutes: null,
    });
  });

  it('keep the value between "is" and "is one of"', () => {
    const [condition] = emptyDraft().conditions;
    const one = { ...condition!, value: '5710' };
    const many = withOperator(one, 'in');
    expect(many.value).toEqual(['5710']);
    expect(withOperator(many, 'not_in').value).toEqual(['5710']);
    expect(withOperator(many, 'equals').value).toBe('5710');
  });

  it('count text that was typed but not made a chip', () => {
    const draft = emptyDraft();
    const list = { ...withOperator(draft.conditions[0]!, 'in'), value: ['1'], typed: '2, 3 2' };
    const rule = definitionOf({ ...draft, conditions: [list], typedMitreId: ' T1078 ' });
    expect(rule.conditions[0]?.value).toEqual(['1', '2', '3']);
    expect(rule.mitreIds).toEqual(['T1078']);
    expect(isSameDraft({ ...draft, typedMitreId: 'T1078' }, draft)).toBe(false);
  });

  it('start the conditions and the grouping again for another source', () => {
    const draft = withSource(emptyDraft(), 'audit');
    expect(draft.groupBy).toBe('ip_address');
    expect(draft.conditions.map((c) => c.field)).toEqual(['action']);
  });

  it('name each missing or impossible value', () => {
    const draft = emptyDraft();
    const [condition] = draft.conditions;
    const level = withField(condition!, 'events', 'rule_level');
    expect(
      draftErrors({
        ...draft,
        thresholdCount: '1',
        windowMinutes: '',
        conditions: [condition!, { ...level, value: '17' }, withOperator(condition!, 'in')],
      }),
    ).toEqual({
      name: 'Enter a name',
      mitreIds: 'Choose at least one MITRE technique',
      thresholdCount: 'Use a whole number from 2 to 1000',
      windowMinutes: 'Use 1 to 1440 minutes',
      'conditions.0.value': 'Enter a value',
      'conditions.1.value': 'Use a whole number from 0 to 16',
      'conditions.2.value': 'Enter at least one value',
    });
  });
});

it('withoutErrors clears a field and the rows under it', () => {
  const errors = { name: 'x', 'conditions.1.value': 'y' };
  expect(withoutErrors(errors, ['conditions'])).toEqual({ name: 'x' });
});

it('differences lists only what changed, in words', () => {
  const newer: IRule = {
    ...CUSTOM_RULE,
    thresholdCount: 8,
    enabled: false,
    conditions: [{ field: 'rule_id', op: 'equals', value: '5402' }],
  };
  expect(differences(CUSTOM_RULE, newer)).toEqual([
    { label: 'Conditions', from: 'Wazuh rule is 5402 or 5403', to: 'Wazuh rule is 5402' },
    { label: 'Matches', from: '3', to: '8' },
    { label: 'State', from: 'on', to: 'off' },
  ]);
});

it('fieldErrorsFrom puts an error in a list on the list', () => {
  const data = {
    data: [
      { field: 'conditions.1.value.0', message: 'This value has the wrong form' },
      { field: 'mitreIds.2', message: 'Use MITRE technique ids' },
      { field: '', message: 'Unrecognized key' },
    ],
  };
  const err = new AxiosError('x', '400', undefined, null, { status: 400, data } as AxiosResponse);
  expect(fieldErrorsFrom(err)).toEqual({
    'conditions.1.value': 'This value has the wrong form',
    mitreIds: 'Use MITRE technique ids',
  });
});

it('the technique list holds only ids the server accepts', () => {
  const ids = Object.keys(MITRE_TECHNIQUES);
  expect(ids.length).toBeGreaterThan(600);
  expect(ids.filter((id) => !/^T\d{4}(\.\d{3})?$/.test(id))).toEqual([]);
  expect(MITRE_TECHNIQUES['T1110.001']).toBe('Password Guessing');
});
