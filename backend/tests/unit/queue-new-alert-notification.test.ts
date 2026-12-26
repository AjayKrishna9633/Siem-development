import { describe, expect, it } from 'vitest';
import { queueNewAlertNotification } from '../../src/application/use-cases/alerts/queue-new-alert-notification.ts';
import type { IQueuedNotification } from '../../src/application/interfaces/repositories/alert-notification-queue.interface.ts';
import { AlertSeverity } from '../../src/domain/enums/AlertSeverity.ts';
import { AlertSource } from '../../src/domain/enums/AlertSource.ts';
import type { AlertCooldownKey, IAlertSettings } from '../../src/domain/types/alert.types.ts';

const settings = {
  notifyMinSeverity: AlertSeverity.HIGH,
  notifyCooldownMinutes: 30,
  notifyDigest: true,
  digestThreshold: 5,
} as IAlertSettings;

const keys: [string, AlertCooldownKey][] = [
  ['a Wazuh alert', { source: AlertSource.WAZUH, ruleId: '5712', agentId: '001' }],
  ["a SIEMple rule's alert", { source: AlertSource.RULE, ruleRef: 'r1', groupKey: '203.0.113.7' }],
];

const fakeQueue = (facts: { last?: Date; queuedRecently?: number } = {}) => {
  const asked: AlertCooldownKey[] = [];
  const queued: { alertId: string; items: readonly IQueuedNotification[] }[] = [];
  return {
    asked,
    queued,
    lastNotifiedAt: async (key: AlertCooldownKey) => {
      asked.push(key);
      return facts.last ?? null;
    },
    countQueuedSince: async () => facts.queuedRecently ?? 0,
    queueNotifications: async (alertId: string, items: readonly IQueuedNotification[]) => {
      queued.push({ alertId, items });
    },
  };
};

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

describe.each(keys)('announcing %s', (_name, cooldownKey) => {
  const high = { alertId: 'a1', severity: AlertSeverity.HIGH, cooldownKey };

  it('queues one message per channel, and looks up the cooldown by its key', async () => {
    const queue = fakeQueue();
    expect(await queueNewAlertNotification(queue, high, settings, ['email', 'telegram'])).toBe(2);
    expect(queue.asked).toEqual([cooldownKey]);
    expect(queue.queued).toEqual([
      {
        alertId: 'a1',
        items: [
          { channel: 'email', held: false },
          { channel: 'telegram', held: false },
        ],
      },
    ]);
  });

  it('stays quiet below the severity, without a channel, and within the cooldown', async () => {
    const low = { ...high, severity: AlertSeverity.MEDIUM };
    const recent = fakeQueue({ last: minutesAgo(29) });
    const quiet = fakeQueue();
    expect(await queueNewAlertNotification(quiet, low, settings, ['email'])).toBe(0);
    expect(await queueNewAlertNotification(quiet, high, settings, [])).toBe(0);
    expect(await queueNewAlertNotification(recent, high, settings, ['email'])).toBe(0);
    expect([...quiet.queued, ...recent.queued]).toEqual([]);
  });

  it('speaks again once the cooldown is over', async () => {
    const queue = fakeQueue({ last: minutesAgo(31) });
    expect(await queueNewAlertNotification(queue, high, settings, ['email'])).toBe(1);
  });

  it('holds it for the digest during a burst, unless it is critical', async () => {
    const queue = fakeQueue({ queuedRecently: 5 });
    await queueNewAlertNotification(queue, high, settings, ['email']);
    await queueNewAlertNotification(
      queue,
      { ...high, severity: AlertSeverity.CRITICAL },
      settings,
      ['email'],
    );
    expect(queue.queued.map((q) => q.items[0]?.held)).toEqual([true, false]);
  });
});
