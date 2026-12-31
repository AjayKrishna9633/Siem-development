import { describe, expect, it } from 'vitest';
import { draftOf, huntFromParams, huntKey, huntOf, huntToParams } from './hunt.ts';
import type { IHunt } from '../types/hunt.types.ts';

const LEVEL = { field: 'rule_level', op: 'gte', value: 5 } as const;
const read = (query: string) => huntFromParams(new URLSearchParams(query));
const withConditions = (value: unknown) =>
  read(new URLSearchParams({ conditions: JSON.stringify(value) }).toString());

describe('a hunt in the URL', () => {
  it.each<[string, IHunt]>([
    ['equals', hunt({ field: 'src_ip', op: 'equals', value: '203.0.113.7' })],
    ['in', hunt({ field: 'rule_id', op: 'in', value: ['5710', '5712'] })],
    ['not_in', hunt({ field: 'src_user', op: 'not_in', value: ['a, b', 'é"\'&=+%#', ' x'] })],
    ['contains', hunt({ field: 'mitre_ids', op: 'contains', value: 'T1110.001' })],
    ['gte', hunt({ field: 'rule_level', op: 'gte', value: 0 })],
    ['lte', hunt({ field: 'rule_level', op: 'lte', value: 16 })],
    ['starts_with', hunt({ field: 'location', op: 'starts_with', value: 'C:\\Windows' })],
    ['several, with text and a range', { ...hunt(LEVEL, LEVEL), q: '50% & more', range: '30d' }],
    [
      'custom times',
      {
        ...hunt(LEVEL),
        range: 'custom',
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-05T00:00:00.000Z',
      },
    ],
  ])('comes back the same: %s', (_, original) => {
    const link = huntToParams(original).toString();
    expect(read(link)).toEqual({ hunt: original, incomplete: false });
    expect(huntKey(huntOf(draftOf(original)))).toBe(link);
  });

  it('is empty, and complete, without any', () => {
    expect(read('')).toEqual({ hunt: { conditions: [], range: '7d' }, incomplete: false });
  });

  it.each([
    ['an unknown field', { ...LEVEL, field: 'event' }],
    ["a field of the object's own kind", { ...LEVEL, field: 'constructor' }],
    ['an audit field', { field: 'action', op: 'equals', value: 'x' }],
    ['a test the field does not have', { ...LEVEL, op: 'contains' }],
    ['text for a level', { ...LEVEL, value: '5' }],
    ['a level out of range', { ...LEVEL, value: 17 }],
    ['one value for a list', { field: 'src_ip', op: 'in', value: 'x' }],
    ['a list for one value', { field: 'src_ip', op: 'equals', value: ['x'] }],
    ['numbers in a list', { field: 'rule_id', op: 'in', value: [5710] }],
    ['an empty value', { field: 'src_ip', op: 'equals', value: '' }],
    ['no object', 'rule_level'],
    ['null', null],
  ])('drops %s and says so', (_, bad) => {
    expect(withConditions([LEVEL, bad])).toEqual({ hunt: hunt(LEVEL), incomplete: true });
  });

  it('drops conditions after the fifth, and what is not a list', () => {
    const six = withConditions(Array(6).fill(LEVEL));
    expect(six.hunt.conditions).toHaveLength(5);
    expect(six.incomplete).toBe(true);
    expect(withConditions({ 0: LEVEL })).toMatchObject({ incomplete: true });
    expect(read('conditions=[{')).toMatchObject({ incomplete: true });
  });

  it.each([
    'q=ab',
    `q=${'a'.repeat(101)}`,
    'range=1y',
    'range=custom&from=never',
    'range=custom&to=x',
  ])('drops %s and says so', (query) => {
    const { hunt: rest, incomplete } = read(query);
    expect(incomplete).toBe(true);
    expect(rest.q ?? rest.from ?? rest.to).toBeUndefined();
  });
});

function hunt(...conditions: IHunt['conditions']): IHunt {
  return { conditions, range: '7d' };
}
