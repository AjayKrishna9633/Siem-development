import { describe, expect, it } from 'vitest';
import { AlertSeverity } from '../../src/domain/enums/AlertSeverity.ts';
import { AlertStatus } from '../../src/domain/enums/AlertStatus.ts';
import { Permission } from '../../src/domain/enums/Permission.ts';
import { UserRole } from '../../src/domain/enums/UserRole.ts';
import { hasPermission } from '../../src/domain/policies/permissions.policy.ts';
import { severityForLevel } from '../../src/domain/policies/alert-severity.policy.ts';
import {
  canTransition,
  requiredAlertPermissions,
} from '../../src/domain/policies/alert-transitions.policy.ts';
import {
  groupEvents,
  isWithinWindow,
  windowMs,
} from '../../src/domain/policies/alert-grouping.policy.ts';
import {
  isNotifiedSeverity,
  isWithinCooldown,
  nextAttemptAt,
} from '../../src/domain/policies/alert-notification.policy.ts';
import type { AlertAction } from '../../src/domain/types/alert.types.ts';

const { NEW, ACKNOWLEDGED, INVESTIGATING, RESOLVED, FALSE_POSITIVE } = AlertStatus;

describe('severityForLevel', () => {
  it.each([
    [0, AlertSeverity.LOW],
    [6, AlertSeverity.LOW],
    [7, AlertSeverity.MEDIUM],
    [10, AlertSeverity.MEDIUM],
    [11, AlertSeverity.MEDIUM],
    [12, AlertSeverity.HIGH],
    [14, AlertSeverity.HIGH],
    [15, AlertSeverity.CRITICAL],
    [16, AlertSeverity.CRITICAL],
  ])('level %i is %s', (level, severity) => {
    expect(severityForLevel(level)).toBe(severity);
  });
});

describe('canTransition', () => {
  const ALLOWED: Record<AlertStatus, AlertStatus[]> = {
    [NEW]: [ACKNOWLEDGED, INVESTIGATING, RESOLVED, FALSE_POSITIVE],
    [ACKNOWLEDGED]: [INVESTIGATING, RESOLVED, FALSE_POSITIVE],
    [INVESTIGATING]: [RESOLVED, FALSE_POSITIVE],
    [RESOLVED]: [INVESTIGATING],
    [FALSE_POSITIVE]: [INVESTIGATING],
  };
  const all = Object.values(AlertStatus);
  const pairs = all.flatMap((from) =>
    all.map((to) => [from, to, ALLOWED[from].includes(to)] as const),
  );

  it.each(pairs)('%s → %s allowed: %s', (from, to, allowed) => {
    expect(canTransition(from, to)).toBe(allowed);
  });

  it('never goes backwards between open statuses', () => {
    expect(canTransition(INVESTIGATING, ACKNOWLEDGED)).toBe(false);
    expect(canTransition(ACKNOWLEDGED, NEW)).toBe(false);
  });

  it('reopens only to investigating', () => {
    expect(canTransition(RESOLVED, NEW)).toBe(false);
    expect(canTransition(FALSE_POSITIVE, ACKNOWLEDGED)).toBe(false);
    expect(canTransition(RESOLVED, FALSE_POSITIVE)).toBe(false);
  });
});

describe('who may do what to an alert', () => {
  const ACTIONS: [string, AlertAction][] = [
    ['acknowledge', { kind: 'status', to: ACKNOWLEDGED }],
    ['investigate', { kind: 'status', to: INVESTIGATING }],
    ['resolve', { kind: 'status', to: RESOLVED }],
    ['mark false positive', { kind: 'status', to: FALSE_POSITIVE }],
    ['assign', { kind: 'assign' }],
    ['add a note', { kind: 'note' }],
    ['escalate', { kind: 'escalate' }],
  ];
  const allowed = (role: UserRole, action: AlertAction, escalated: boolean) =>
    requiredAlertPermissions(action, escalated).every((p) => hasPermission(role, p));

  it.each(ACTIONS)('every role may %s an alert that is not escalated', (_, action) => {
    for (const role of Object.values(UserRole)) expect(allowed(role, action, false)).toBe(true);
  });

  it.each(ACTIONS.filter(([name]) => name !== 'escalate'))(
    'on an escalated alert, only T2 and admins may %s',
    (_, action) => {
      expect(allowed(UserRole.T1_ANALYST, action, true)).toBe(false);
      expect(allowed(UserRole.T2_ANALYST, action, true)).toBe(true);
      expect(allowed(UserRole.ADMIN, action, true)).toBe(true);
    },
  );

  it('asks for close_fp only to mark a false positive', () => {
    expect(requiredAlertPermissions({ kind: 'status', to: FALSE_POSITIVE }, false)).toEqual([
      Permission.ALERTS_TRIAGE,
      Permission.ALERTS_CLOSE_FALSE_POSITIVE,
    ]);
    expect(requiredAlertPermissions({ kind: 'status', to: RESOLVED }, false)).toEqual([
      Permission.ALERTS_TRIAGE,
    ]);
  });

  it('lets Tier 1 escalate, which needs only triage', () => {
    expect(requiredAlertPermissions({ kind: 'escalate' }, false)).toEqual([
      Permission.ALERTS_TRIAGE,
    ]);
  });
});

describe('grouping', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 12, 10, minute));
  const ev = (minute: number) => ({ eventTime: at(minute), minute });
  const W = windowMs(15);
  const minutes = (events: { minute: number }[]) => events.map((e) => e.minute);

  it('takes an event inside the window, and at its edges', () => {
    const span = { firstSeen: at(20), lastSeen: at(30) };
    expect(isWithinWindow(span, at(25), W)).toBe(true);
    expect(isWithinWindow(span, at(45), W)).toBe(true);
    expect(isWithinWindow(span, at(5), W)).toBe(true);
    expect(isWithinWindow(span, at(46), W)).toBe(false);
    expect(isWithinWindow(span, at(4), W)).toBe(false);
  });

  it('joins repeats to the open alert and slides the window with them', () => {
    const open = { firstSeen: at(0), lastSeen: at(0) };
    const result = groupEvents([ev(14), ev(28), ev(42)], open, W);
    expect(minutes(result.joined)).toEqual([14, 28, 42]);
    expect(result.created).toEqual([]);
  });

  it('starts a new alert after a quiet gap longer than the window', () => {
    const open = { firstSeen: at(0), lastSeen: at(0) };
    const result = groupEvents([ev(10), ev(40), ev(50)], open, W);
    expect(minutes(result.joined)).toEqual([10]);
    expect(result.created.map(minutes)).toEqual([[40, 50]]);
  });

  it('groups a batch with no open alert into as many alerts as it has bursts', () => {
    const result = groupEvents([ev(59), ev(0), ev(5), ev(30), ev(31)], null, W);
    expect(result.joined).toEqual([]);
    expect(result.created.map(minutes)).toEqual([[0, 5], [30, 31], [59]]);
  });

  it('takes a late event that falls inside the open alert span', () => {
    const open = { firstSeen: at(10), lastSeen: at(40) };
    const result = groupEvents([ev(20)], open, W);
    expect(minutes(result.joined)).toEqual([20]);
  });
});

describe('notifications', () => {
  it('announces alerts at or above the chosen severity', () => {
    const { LOW, MEDIUM, HIGH, CRITICAL } = AlertSeverity;
    expect([LOW, MEDIUM, HIGH, CRITICAL].map((s) => isNotifiedSeverity(s, HIGH))).toEqual([
      false,
      false,
      true,
      true,
    ]);
    expect([LOW, MEDIUM, HIGH, CRITICAL].map((s) => isNotifiedSeverity(s, MEDIUM))).toEqual([
      false,
      true,
      true,
      true,
    ]);
    expect(isNotifiedSeverity(LOW, LOW)).toBe(true);
    expect(isNotifiedSeverity(HIGH, CRITICAL)).toBe(false);
  });

  it('holds a new announcement within the cooldown', () => {
    const now = new Date('2026-12-12T10:30:00Z');
    expect(isWithinCooldown(null, now, 30)).toBe(false);
    expect(isWithinCooldown(new Date('2026-12-12T10:01:00Z'), now, 30)).toBe(true);
    expect(isWithinCooldown(new Date('2026-12-12T10:00:00Z'), now, 30)).toBe(false);
    expect(isWithinCooldown(new Date('2026-12-12T10:29:59Z'), now, 0)).toBe(false);
  });

  it('retries after 1, 5 and 15 minutes, then gives up', () => {
    const now = new Date('2026-12-12T10:00:00Z');
    expect(nextAttemptAt(1, now)?.toISOString()).toBe('2026-12-12T10:01:00.000Z');
    expect(nextAttemptAt(2, now)?.toISOString()).toBe('2026-12-12T10:05:00.000Z');
    expect(nextAttemptAt(3, now)?.toISOString()).toBe('2026-12-12T10:15:00.000Z');
    expect(nextAttemptAt(4, now)).toBeNull();
  });
});
