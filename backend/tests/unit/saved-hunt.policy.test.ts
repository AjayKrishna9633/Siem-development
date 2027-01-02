import { describe, expect, it } from 'vitest';
import { RuleOperator } from '../../src/domain/enums/DetectionRule.ts';
import { HuntRange } from '../../src/domain/enums/HuntRange.ts';
import { savedHuntAccess, savedHuntProblems } from '../../src/domain/policies/saved-hunt.policy.ts';
import type { ISavedHuntContents } from '../../src/domain/types/saved-hunt.types.ts';

const HUNT: ISavedHuntContents = {
  name: 'Failed logins',
  conditions: [{ field: 'rule_id', op: RuleOperator.EQUALS, value: '5710' }],
  q: null,
  range: HuntRange.WEEK,
  shared: false,
};
const problems = (patch: Partial<ISavedHuntContents>) =>
  savedHuntProblems({ ...HUNT, ...patch }).map(({ path, message }) => [path.join('.'), message]);

describe('savedHuntProblems', () => {
  it.each(Object.values(HuntRange))('accepts a good hunt over %s', (range) => {
    expect(problems({ range })).toEqual([]);
  });

  it('takes a name of 1 to 120 characters', () => {
    const message = 'Use 1 to 120 characters';
    expect(problems({ name: 'a' })).toEqual([]);
    expect(problems({ name: 'a'.repeat(120) })).toEqual([]);
    expect(problems({ name: '' })).toEqual([['name', message]]);
    expect(problems({ name: '   ' })).toEqual([['name', message]]);
    expect(problems({ name: 'a'.repeat(121) })).toEqual([['name', message]]);
  });

  it('takes no text, or 3 to 100 characters', () => {
    const message = 'Use 3 to 100 characters';
    expect(problems({ q: 'abc' })).toEqual([]);
    expect(problems({ q: 'a'.repeat(100) })).toEqual([]);
    expect(problems({ q: '' })).toEqual([['q', message]]);
    expect(problems({ q: 'ab' })).toEqual([['q', message]]);
    expect(problems({ q: 'a'.repeat(101) })).toEqual([['q', message]]);
  });

  it('refuses the character Postgres cannot store', () => {
    const message = 'The text has a character that is not allowed';
    expect(problems({ name: 'a\0b', q: 'abc\0' })).toEqual([
      ['name', message],
      ['q', message],
    ]);
  });

  it('refuses another range, and conditions a hunt could not search', () => {
    expect(problems({ range: 'custom' as HuntRange })).toEqual([
      ['range', 'Choose one of the time ranges'],
    ]);
    expect(problems({ conditions: [] })).toEqual([['conditions', 'Use 1 to 5 conditions']]);
    const audit = { field: 'action', op: RuleOperator.EQUALS, value: 'auth.login.failure' };
    expect(problems({ conditions: [audit] })).toEqual([
      ['conditions.0.field', 'This field is not available'],
    ]);
  });
});

describe('savedHuntAccess', () => {
  const access = (userId: string, shared: boolean, canCurate: boolean) =>
    savedHuntAccess({ ownerId: 'owner', shared }, { userId, canCurate });

  it.each([
    ['the owner, private', 'owner', false, false, { see: true, edit: true, unshare: true }],
    ['the owner, shared', 'owner', true, false, { see: true, edit: true, unshare: true }],
    ['someone else, private', 'x', false, false, { see: false, edit: false, unshare: false }],
    ['someone else, shared', 'x', true, false, { see: true, edit: false, unshare: false }],
    ['a curator, private', 'x', false, true, { see: false, edit: false, unshare: false }],
    ['a curator, shared', 'x', true, true, { see: true, edit: false, unshare: true }],
  ])('%s', (_, userId, shared, canCurate, expected) => {
    expect(access(userId, shared, canCurate)).toEqual(expected);
  });
});
