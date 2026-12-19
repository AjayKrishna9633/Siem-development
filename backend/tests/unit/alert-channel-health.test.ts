import { describe, expect, it } from 'vitest';
import { channelHealth } from '../../src/domain/policies/alert-notification.policy.ts';

const at = (iso: string) => new Date(iso);
const base = { enabled: true, sent: 0, failed: 0, lastSentAt: null, lastFailedAt: null };

describe('channelHealth', () => {
  it('is off when the channel is turned off, whatever happened before', () => {
    expect(
      channelHealth({ ...base, enabled: false, failed: 3, lastFailedAt: at('2026-01-01T10:00Z') }),
    ).toBe('off');
  });

  it('has no data when nothing was sent or failed', () => {
    expect(channelHealth(base)).toBe('no_data');
  });

  it('is working when sends succeeded and none failed', () => {
    expect(channelHealth({ ...base, sent: 4, lastSentAt: at('2026-01-01T10:00Z') })).toBe(
      'working',
    );
  });

  it('is failing when it failed and has not sent since', () => {
    expect(channelHealth({ ...base, failed: 1, lastFailedAt: at('2026-01-01T10:00Z') })).toBe(
      'failing',
    );
  });

  it('is failing when the last failure is newer than the last send', () => {
    expect(
      channelHealth({
        ...base,
        sent: 5,
        failed: 2,
        lastSentAt: at('2026-01-01T09:00Z'),
        lastFailedAt: at('2026-01-01T10:00Z'),
      }),
    ).toBe('failing');
  });

  it('is degraded when it failed earlier but sent since', () => {
    expect(
      channelHealth({
        ...base,
        sent: 5,
        failed: 2,
        lastSentAt: at('2026-01-01T10:00Z'),
        lastFailedAt: at('2026-01-01T09:00Z'),
      }),
    ).toBe('degraded');
  });
});
