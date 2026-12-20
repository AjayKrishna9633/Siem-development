import type { IAlertChannelCheckRepository } from '../../interfaces/repositories/alert-channel-check.repository.interface.ts';
import type { IChannelDeliveryTotals } from '../../interfaces/repositories/alert-notification.repository.interface.ts';
import type { IAlertChannelDelivery } from '../../types/use-case/alert-settings.types.ts';
import type {
  AlertChannel,
  AlertChannelHealth,
  IAlertSettings,
} from '../../../domain/types/alert.types.ts';
import { explainDeliveryError } from '../../../domain/policies/alert-delivery-error.policy.ts';
import {
  channelHealth,
  enabledChannels,
  withLatestCheck,
} from '../../../domain/policies/alert-notification.policy.ts';

export const ALERT_CHANNELS: readonly AlertChannel[] = ['email', 'telegram'];

export interface IChannelAssessment {
  enabled: boolean;
  // The resendable count isn't known from the outbox totals; the delivery status adds it.
  delivery: Omit<IAlertChannelDelivery, 'resendable'>;
  // The state from real notifications alone, without test notifications.
  realDeliveryHealth: AlertChannelHealth;
}

// How each channel is doing, from the outbox and the test results. The Delivery panel and the
// monitor that announces a broken channel both read this, so they always agree.
export const assessChannels = (input: {
  settings: IAlertSettings;
  totals: readonly IChannelDeliveryTotals[];
  checks: Awaited<ReturnType<IAlertChannelCheckRepository['latestSince']>>;
}): IChannelAssessment[] => {
  const enabled = enabledChannels(input.settings);
  return ALERT_CHANNELS.map((channel) => {
    const t = input.totals.find((x) => x.channel === channel);
    const test = input.checks.find((x) => x.channel === channel) ?? null;
    const real = {
      lastSentAt: t?.lastSentAt ?? null,
      lastFailedAt: t?.lastFailedAt ?? null,
      lastError: t?.lastError ?? null,
    };
    // A test counts as evidence for the state and the last times, but not in the counts.
    const evidence = withLatestCheck(real, test);
    const base = { enabled: enabled.includes(channel), sent: t?.sent ?? 0, failed: t?.failed ?? 0 };
    return {
      enabled: base.enabled,
      realDeliveryHealth: channelHealth({ ...base, ...real }),
      delivery: {
        channel,
        health: channelHealth({
          ...base,
          lastSentAt: evidence.lastSentAt,
          lastFailedAt: evidence.lastFailedAt,
        }),
        sent: base.sent,
        failed: base.failed,
        retrying: t?.retrying ?? 0,
        held: t?.held ?? 0,
        lastSentAt: evidence.lastSentAt?.toISOString() ?? null,
        lastFailedAt: evidence.lastFailedAt?.toISOString() ?? null,
        lastError: evidence.lastError,
        explanation: explainDeliveryError(channel, evidence.lastError),
        lastTest: test && {
          ok: test.ok,
          at: test.checkedAt.toISOString(),
          error: test.error,
          explanation: explainDeliveryError(channel, test.error),
        },
      },
    };
  });
};
