import { describe, expect, it } from 'vitest';
import { resolveTimeRange } from '../../src/application/use-cases/shared/time-range.ts';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const NOW = new Date('2026-12-27T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const resolve = (query: { from?: Date; to?: Date }) =>
  resolveTimeRange(query, NOW, { defaultMs: DAY, maxDays: 90 });

describe('resolveTimeRange', () => {
  it('starts the default range back from now and leaves its end open', () => {
    expect(resolve({})).toEqual({ from: ago(DAY) });
  });

  it('starts the default range back from the chosen end', () => {
    expect(resolve({ to: ago(DAY) })).toEqual({ from: ago(2 * DAY), to: ago(DAY) });
  });

  it('accepts the last 90 days from a computer that is up to an hour behind', () => {
    expect(resolve({ from: ago(90 * DAY + 59 * MINUTE) }).from).toEqual(
      ago(90 * DAY + 59 * MINUTE),
    );
    expect(() => resolve({ from: ago(90 * DAY + 61 * MINUTE) })).toThrow(/at most 90 days/);
  });

  it('gives a range with an end exactly 90 days', () => {
    expect(resolve({ from: ago(90 * DAY), to: NOW }).to).toEqual(NOW);
    expect(() => resolve({ from: ago(90 * DAY + 1), to: NOW })).toThrow(/at most 90 days/);
  });

  it('accepts a start from a computer that is ahead, but not one after the chosen end', () => {
    expect(resolve({ from: ago(-5 * MINUTE) })).toEqual({ from: ago(-5 * MINUTE) });
    expect(() => resolve({ from: NOW, to: NOW })).toThrow(/before its end/);
  });
});
