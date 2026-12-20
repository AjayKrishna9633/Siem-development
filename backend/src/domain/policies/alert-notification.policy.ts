import { AlertSeverity } from '../enums/AlertSeverity.ts';
import { ALERT_NOTIFY } from '../constants/alerts.ts';
import { isClosedStatus } from './alert-transitions.policy.ts';
import type { AlertStatus } from '../enums/AlertStatus.ts';
import type {
  AlertChannel,
  AlertChannelHealth,
  AlertLifecycleEvent,
  IAlertSettings,
} from '../types/alert.types.ts';

const SEVERITY_ORDER: readonly AlertSeverity[] = [
  AlertSeverity.LOW,
  AlertSeverity.MEDIUM,
  AlertSeverity.HIGH,
  AlertSeverity.CRITICAL,
];

export const isNotifiedSeverity = (severity: AlertSeverity, minimum: AlertSeverity): boolean =>
  SEVERITY_ORDER.indexOf(severity) >= SEVERITY_ORDER.indexOf(minimum);

// Per rule and agent: a rule that keeps reopening isn't announced again within the cooldown.
export const isWithinCooldown = (
  lastNotifiedAt: Date | null,
  now: Date,
  cooldownMinutes: number,
): boolean =>
  lastNotifiedAt !== null && now.getTime() - lastNotifiedAt.getTime() < cooldownMinutes * 60_000;

export const NOTIFY_RETRY_MINUTES: readonly number[] = [1, 5, 15];

// Null means give up.
export const nextAttemptAt = (attempts: number, now: Date): Date | null => {
  const minutes = NOTIFY_RETRY_MINUTES[attempts - 1];
  return minutes === undefined ? null : new Date(now.getTime() + minutes * 60_000);
};

// Moving into a closed status closes the alert; leaving one reopens it. Open to open is routine.
export const statusChangeEvent = (
  from: AlertStatus,
  to: AlertStatus,
): AlertLifecycleEvent | null => {
  if (isClosedStatus(from) === isClosedStatus(to)) return null;
  return isClosedStatus(to) ? 'closed' : 'reopened';
};

// Escalating is a deliberate human act, so it is announced whatever the severity.
// The other events follow "Notify from", so a quiet alert stays quiet.
export const isLifecycleNotified = (
  event: AlertLifecycleEvent,
  severity: AlertSeverity,
  settings: IAlertSettings,
): boolean =>
  settings.notifyEvents.includes(event) &&
  (event === 'escalated' || isNotifiedSeverity(severity, settings.notifyMinSeverity));

// When to try again after Telegram asked us to slow down.
export const rateLimitRetryAt = (retryAfterSeconds: number | null, now: Date): Date => {
  const asked = retryAfterSeconds ?? ALERT_NOTIFY.RATE_LIMIT_DEFAULT_WAIT_SECONDS;
  const seconds = Math.min(
    asked + ALERT_NOTIFY.RATE_LIMIT_MARGIN_SECONDS,
    ALERT_NOTIFY.RATE_LIMIT_MAX_WAIT_MINUTES * 60,
  );
  return new Date(now.getTime() + seconds * 1000);
};

// A notification kept waiting this long is no longer worth sending.
export const isTooOldToRetry = (createdAt: Date, now: Date): boolean =>
  now.getTime() - createdAt.getTime() > ALERT_NOTIFY.RATE_LIMIT_GIVE_UP_MINUTES * 60_000;

export interface IChannelEvidence {
  lastSentAt: Date | null;
  lastFailedAt: Date | null;
  lastError: string | null;
}

export interface ILatestCheck {
  ok: boolean;
  checkedAt: Date;
  error: string | null;
}

const later = (a: Date | null, b: Date): Date => (a && a.getTime() > b.getTime() ? a : b);

// A test notification is as good as a real one as evidence: one that goes through shows the
// channel works now, and one that fails shows it doesn't. Only the newest test can matter, since
// an older one is always overtaken by it.
export const withLatestCheck = (
  evidence: IChannelEvidence,
  check: ILatestCheck | null,
): IChannelEvidence => {
  if (!check) return evidence;
  if (check.ok) return { ...evidence, lastSentAt: later(evidence.lastSentAt, check.checkedAt) };
  const failedBefore = evidence.lastFailedAt;
  return {
    ...evidence,
    lastFailedAt: later(failedBefore, check.checkedAt),
    lastError:
      !failedBefore || check.checkedAt.getTime() >= failedBefore.getTime()
        ? check.error
        : evidence.lastError,
  };
};

export type IncidentStep = 'open' | 'close' | 'keep';

// Whether a channel's break is announced, goes on, or is over. It opens only on real notifications
// that gave up (a test that fails on a healthy channel is the admin looking at it already), and
// closes as soon as the channel isn't failing, which a test that goes through also shows.
export const incidentStep = (facts: {
  enabled: boolean;
  open: boolean;
  realDeliveriesFailing: boolean;
  failing: boolean;
}): IncidentStep => {
  if (!facts.enabled) return facts.open ? 'close' : 'keep';
  if (!facts.open) return facts.realDeliveriesFailing && facts.failing ? 'open' : 'keep';
  return facts.failing ? 'keep' : 'close';
};

export interface IRouteCandidate {
  channel: AlertChannel;
  enabled: boolean;
  failing: boolean;
}

// The channel to carry a notice about another one: turned on and not itself failing. A recovery
// notice may use the channel that recovered when there is no other.
export const noticeRoute = (
  about: AlertChannel,
  candidates: readonly IRouteCandidate[],
  allowSelf: boolean,
): AlertChannel | null => {
  const usable = candidates.filter((c) => c.enabled && !c.failing);
  return (
    usable.find((c) => c.channel !== about)?.channel ??
    (allowSelf ? (usable.find((c) => c.channel === about)?.channel ?? null) : null)
  );
};

// Past the threshold of new-alert messages to a channel within the window, a burst has started:
// the rest are held for one digest. A critical alert is never held, and with the setting off
// nothing is.
export const shouldHoldForDigest = (facts: {
  enabled: boolean;
  severity: AlertSeverity;
  queuedRecently: number;
  threshold: number;
}): boolean =>
  facts.enabled &&
  facts.severity !== AlertSeverity.CRITICAL &&
  facts.queuedRecently >= facts.threshold;

export const enabledChannels = (settings: IAlertSettings): AlertChannel[] => {
  const channels: AlertChannel[] = [];
  if (settings.emailEnabled && settings.emailRecipients.length > 0) channels.push('email');
  if (settings.telegramEnabled && settings.telegramTokenSet && settings.telegramChatId) {
    channels.push('telegram');
  }
  return channels;
};

export interface IChannelDeliveryFacts {
  enabled: boolean;
  sent: number;
  failed: number;
  lastSentAt: Date | null;
  lastFailedAt: Date | null;
}

// Failing: the latest finished attempt failed and nothing has gone out since.
// Degraded: some failed in the window, but the latest send worked.
export const channelHealth = (facts: IChannelDeliveryFacts): AlertChannelHealth => {
  if (!facts.enabled) return 'off';
  const { lastSentAt, lastFailedAt } = facts;
  if (lastFailedAt && (!lastSentAt || lastFailedAt.getTime() > lastSentAt.getTime())) {
    return 'failing';
  }
  if (facts.failed > 0) return 'degraded';
  // A test that went through is a send too, even before any real one.
  return facts.sent > 0 || lastSentAt !== null ? 'working' : 'no_data';
};
