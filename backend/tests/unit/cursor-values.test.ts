import { describe, expect, it } from 'vitest';
import { decodeAlertCursor } from '../../src/application/use-cases/alerts/alert-paging.ts';
import { decodeAuditCursor } from '../../src/application/use-cases/audit/audit-cursor.ts';
import { decodeEventCursor } from '../../src/application/use-cases/events/event-paging.ts';

const TIME = '2028-02-29T23:59:59.123456Z';
const UUID = '7f8b1c2e-5a55-4f6e-9a39-0b8f6f1d2c3a';
const cursor = (t: string, i: string) =>
  Buffer.from(JSON.stringify({ t, i })).toString('base64url');

// Each of these made the database fail, which the API answered with a 500.
describe.each([
  ['event', decodeEventCursor, '42'],
  ['alert', decodeAlertCursor, UUID],
  ['audit', decodeAuditCursor, UUID],
])('a changed %s cursor', (_, decode, id) => {
  it('still accepts a real time', () => {
    expect(() => decode(cursor(TIME, id))).not.toThrow();
  });

  it.each([
    '2026-13-45T00:00:00.000000Z',
    '2026-02-30T00:00:00.000000Z',
    '2026-02-29T00:00:00.000000Z',
    '2026-01-01T25:00:00.000000Z',
    '2026-01-01T00:61:00.000000Z',
    '0000-01-01T00:00:00.000000Z',
  ])('refuses the time %s', (time) => {
    expect(() => decode(cursor(time, id))).toThrow(/cursor is not valid/);
  });
});

describe('an event cursor', () => {
  it('takes ids up to the largest the database holds', () => {
    expect(decodeEventCursor(cursor(TIME, '9223372036854775807')).id).toBe('9223372036854775807');
    for (const id of ['9223372036854775808', '9999999999999999999']) {
      expect(() => decodeEventCursor(cursor(TIME, id))).toThrow(/cursor is not valid/);
    }
  });
});
