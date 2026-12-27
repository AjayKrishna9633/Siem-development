import { describe, expect, it } from 'vitest';
import {
  decodeAlertCursor,
  encodeAlertCursor,
  resolveAlertRange,
} from '../../src/application/use-cases/alerts/alert-paging.ts';

const DAY = 86_400_000;
const cursor = {
  lastSeen: '2026-12-12T09:00:00.123456Z',
  id: '5b1f5a52-8a7e-4c1e-9d2a-0f6b3c4d5e6f',
};

describe('alert paging', () => {
  it('round-trips a cursor', () => {
    expect(decodeAlertCursor(encodeAlertCursor(cursor))).toEqual(cursor);
  });

  it.each([
    'not base64 json',
    Buffer.from('[]').toString('base64url'),
    Buffer.from(JSON.stringify({ t: '2026-12-12', i: cursor.id })).toString('base64url'),
    Buffer.from(JSON.stringify({ t: cursor.lastSeen, i: "1' OR 1=1" })).toString('base64url'),
  ])('refuses a bad cursor: %s', (raw) => {
    expect(() => decodeAlertCursor(raw)).toThrow(/cursor is not valid/);
  });

  it('defaults to the last 30 days and allows at most 90', () => {
    const now = new Date('2026-12-12T00:00:00Z');
    const range = resolveAlertRange({}, now);
    expect(range.to).toBeUndefined();
    expect(now.getTime() - range.from.getTime()).toBe(30 * DAY);
    expect(() => resolveAlertRange({ from: new Date(now.getTime() - 91 * DAY) }, now)).toThrow(
      /at most 90 days/,
    );
    expect(() => resolveAlertRange({ from: now, to: now }, now)).toThrow(/before its end/);
  });
});
