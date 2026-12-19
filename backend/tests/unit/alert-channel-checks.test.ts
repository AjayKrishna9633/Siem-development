import { describe, expect, it } from 'vitest';
import {
  channelHealth,
  withLatestCheck,
} from '../../src/domain/policies/alert-notification.policy.ts';

const at = (iso: string) => new Date(`2026-12-01T${iso}:00Z`);
const none = { lastSentAt: null, lastFailedAt: null, lastError: null };
const failedAt10 = {
  lastSentAt: at('08:00'),
  lastFailedAt: at('10:00'),
  lastError: 'outbox error',
};

describe('withLatestCheck', () => {
  it('changes nothing without a test', () => {
    expect(withLatestCheck(failedAt10, null)).toEqual(failedAt10);
  });

  it('counts a test that went through as a send', () => {
    const merged = withLatestCheck(failedAt10, { ok: true, checkedAt: at('11:00'), error: null });
    expect(merged.lastSentAt).toEqual(at('11:00'));
    expect(merged.lastFailedAt).toEqual(at('10:00'));
  });

  it('keeps a later send when the test is older', () => {
    const merged = withLatestCheck(
      { ...failedAt10, lastSentAt: at('12:00') },
      { ok: true, checkedAt: at('11:00'), error: null },
    );
    expect(merged.lastSentAt).toEqual(at('12:00'));
  });

  it('counts a failed test as a failure, and takes its error when it is the newest', () => {
    const merged = withLatestCheck(
      { ...none, lastSentAt: at('08:00') },
      { ok: false, checkedAt: at('09:00'), error: 'test error' },
    );
    expect(merged).toEqual({
      lastSentAt: at('08:00'),
      lastFailedAt: at('09:00'),
      lastError: 'test error',
    });
  });

  it('keeps the outbox error when it is newer than the failed test', () => {
    const merged = withLatestCheck(failedAt10, {
      ok: false,
      checkedAt: at('09:00'),
      error: 'test error',
    });
    expect(merged.lastFailedAt).toEqual(at('10:00'));
    expect(merged.lastError).toBe('outbox error');
  });
});

describe('a test and the channel state', () => {
  const state = (evidence: ReturnType<typeof withLatestCheck>, failed = 0, sent = 0) =>
    channelHealth({ enabled: true, sent, failed, ...evidence });

  it('clears a failing channel once a test goes through', () => {
    expect(state(failedAt10, 1)).toBe('failing');
    const after = withLatestCheck(failedAt10, { ok: true, checkedAt: at('11:00'), error: null });
    expect(state(after, 1)).toBe('degraded');
  });

  it('turns a working channel failing when a test fails', () => {
    const working = { ...none, lastSentAt: at('08:00') };
    expect(state(working, 0, 3)).toBe('working');
    const after = withLatestCheck(working, { ok: false, checkedAt: at('09:00'), error: 'x' });
    expect(state(after, 0, 3)).toBe('failing');
  });

  it('turns a channel with no history working after a test that goes through', () => {
    expect(state(none)).toBe('no_data');
    expect(state(withLatestCheck(none, { ok: true, checkedAt: at('09:00'), error: null }))).toBe(
      'working',
    );
  });
});
