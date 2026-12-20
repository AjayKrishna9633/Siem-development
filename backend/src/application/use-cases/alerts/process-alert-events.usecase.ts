import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type {
  IAlertCandidateEvent,
  IAlertCreationBatch,
  IAlertCreationRepository,
} from '../../interfaces/repositories/alert-creation.repository.interface.ts';
import { eventKey } from '../../interfaces/repositories/alert-creation.repository.interface.ts';
import type { IQueuedNotification } from '../../interfaces/repositories/alert-creation.repository.interface.ts';
import { ALERT_DIGEST } from '../../../domain/constants/alerts.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { IProcessAlertEventsUseCase } from '../../interfaces/use-cases/alerts.interface.ts';
import type { IAlertCreationResult } from '../../types/use-case/alert.types.ts';
import type { AlertChannel, IAlertSettings } from '../../../domain/types/alert.types.ts';
import { severityForLevel } from '../../../domain/policies/alert-severity.policy.ts';
import { groupEvents, windowMs } from '../../../domain/policies/alert-grouping.policy.ts';
import {
  enabledChannels,
  isNotifiedSeverity,
  isWithinCooldown,
  shouldHoldForDigest,
} from '../../../domain/policies/alert-notification.policy.ts';

// Ids read per batch; the cursor moves past them whether or not any qualified.
export const ALERT_BATCH_SPAN = 5000;
export const ALERT_MAX_BATCHES = 10;

interface IBatchResult extends Omit<IAlertCreationResult, 'batches'> {
  more: boolean;
}

const emptyResult = (): IAlertCreationResult => ({
  batches: 0,
  eventsRead: 0,
  alertsCreated: 0,
  alertsUpdated: 0,
  eventsLinked: 0,
  notificationsQueued: 0,
});

const groupKey = (e: IAlertCandidateEvent) => `${e.ruleId}|${e.agentId}`;

const newest = (events: readonly IAlertCandidateEvent[]): IAlertCandidateEvent =>
  events.reduce((a, b) => (b.eventTime >= a.eventTime ? b : a));

// Each batch, its links and the cursor move commit together: a crash re-reads, nothing double-counts.
@injectable()
export class ProcessAlertEventsUseCase implements IProcessAlertEventsUseCase {
  constructor(
    @inject(TYPES.AlertCreationRepository) private readonly _alerts: IAlertCreationRepository,
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
  ) {}

  async execute(): Promise<IAlertCreationResult> {
    const settings = await this._settings.get();
    const channels = enabledChannels(settings);
    const total = emptyResult();

    for (let i = 0; i < ALERT_MAX_BATCHES; i++) {
      const result = await this._alerts.runBatch((batch) => this.batch(batch, settings, channels));
      if (!result) break;
      total.batches++;
      total.eventsRead += result.eventsRead;
      total.alertsCreated += result.alertsCreated;
      total.alertsUpdated += result.alertsUpdated;
      total.eventsLinked += result.eventsLinked;
      total.notificationsQueued += result.notificationsQueued;
      if (!result.more) break;
    }
    return total;
  }

  private async batch(
    batch: IAlertCreationBatch,
    settings: IAlertSettings,
    channels: readonly AlertChannel[],
  ): Promise<IBatchResult | null> {
    const cursor = await batch.lockCursor();
    const range = await batch.eventRange(cursor, ALERT_BATCH_SPAN);
    if (!range) return null;

    const read = await batch.readEvents(cursor, range.upTo, settings.minLevel);
    const linked = await batch.linkedKeys(read);
    const events = read.filter((e) => !linked.has(eventKey(e)));
    const result: IBatchResult = {
      more: range.more,
      eventsRead: read.length,
      alertsCreated: 0,
      alertsUpdated: 0,
      eventsLinked: 0,
      notificationsQueued: 0,
    };

    const groups = new Map<string, IAlertCandidateEvent[]>();
    for (const e of events) groups.set(groupKey(e), [...(groups.get(groupKey(e)) ?? []), e]);

    const window = windowMs(settings.groupWindowMinutes);
    for (const group of groups.values()) {
      const first = group[0];
      if (!first) continue;
      const earliest = Math.min(...group.map((e) => e.eventTime.getTime()));
      const open = await batch.findOpenAlert(
        first.ruleId,
        first.agentId,
        new Date(earliest - window),
      );
      const { joined, created } = groupEvents(group, open, window);

      if (open && joined.length > 0) {
        result.eventsLinked += await batch.extendAlert(open.id, joined);
        result.alertsUpdated++;
      }
      for (const events of created) {
        const alertId = await this.create(batch, events);
        result.alertsCreated++;
        result.eventsLinked += events.length;
        result.notificationsQueued += await this.notify(batch, alertId, events, settings, channels);
      }
    }

    await batch.moveCursor(range.upTo);
    return result;
  }

  private create(batch: IAlertCreationBatch, events: IAlertCandidateEvent[]): Promise<string> {
    const latest = newest(events);
    const level = Math.max(...events.map((e) => e.ruleLevel));
    return batch.createAlert(
      {
        ruleId: latest.ruleId,
        ruleLevel: level,
        ruleDescription: latest.ruleDescription,
        severity: severityForLevel(level),
        agentId: latest.agentId,
        agentName: latest.agentName,
        mitreIds: [...new Set(events.flatMap((e) => e.mitreIds))].sort(),
      },
      events,
    );
  }

  private async notify(
    batch: IAlertCreationBatch,
    alertId: string,
    events: IAlertCandidateEvent[],
    settings: IAlertSettings,
    channels: readonly AlertChannel[],
  ): Promise<number> {
    const latest = newest(events);
    const level = Math.max(...events.map((e) => e.ruleLevel));
    if (
      channels.length === 0 ||
      !isNotifiedSeverity(severityForLevel(level), settings.notifyMinSeverity)
    )
      return 0;
    const last = await batch.lastNotifiedAt(latest.ruleId, latest.agentId);
    if (isWithinCooldown(last, new Date(), settings.notifyCooldownMinutes)) return 0;
    const severity = severityForLevel(level);
    const since = new Date(Date.now() - ALERT_DIGEST.WINDOW_MINUTES * 60_000);
    const items: IQueuedNotification[] = [];
    for (const channel of channels) {
      // Counted in this same transaction, so a burst inside one batch is seen as it builds.
      const queuedRecently = settings.notifyDigest
        ? await batch.countQueuedSince(channel, since)
        : 0;
      items.push({
        channel,
        held: shouldHoldForDigest({
          enabled: settings.notifyDigest,
          severity,
          queuedRecently,
          threshold: settings.digestThreshold,
        }),
      });
    }
    await batch.queueNotifications(alertId, items);
    return channels.length;
  }
}
