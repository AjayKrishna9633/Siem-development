import type { AlertChannel } from '../../../domain/types/alert.types.ts';

export interface IAlertCandidateEvent {
  id: string;
  eventTime: Date;
  // Microsecond text, so links match the stored event exactly.
  eventTimeText: string;
  ruleId: string;
  ruleLevel: number;
  ruleDescription: string | null;
  agentId: string;
  agentName: string | null;
  mitreIds: string[];
}

export interface IOpenAlertSpan {
  id: string;
  firstSeen: Date;
  lastSeen: Date;
}

export interface INewAlert {
  ruleId: string;
  ruleLevel: number;
  ruleDescription: string | null;
  severity: string;
  agentId: string;
  agentName: string | null;
  mitreIds: string[];
}

// One creation batch, inside one transaction that holds the cursor row.
export interface IQueuedNotification {
  channel: AlertChannel;
  held: boolean;
}

export interface IAlertCreationBatch {
  lockCursor(): Promise<string>;
  // Null when there's nothing past the cursor.
  eventRange(after: string, span: number): Promise<{ upTo: string; more: boolean } | null>;
  readEvents(after: string, upTo: string, minLevel: number): Promise<IAlertCandidateEvent[]>;
  linkedKeys(events: readonly IAlertCandidateEvent[]): Promise<Set<string>>;
  findOpenAlert(ruleId: string, agentId: string, notBefore: Date): Promise<IOpenAlertSpan | null>;
  createAlert(alert: INewAlert, events: readonly IAlertCandidateEvent[]): Promise<string>;
  extendAlert(alertId: string, events: readonly IAlertCandidateEvent[]): Promise<number>;
  lastNotifiedAt(ruleId: string, agentId: string): Promise<Date | null>;
  // New-alert messages queued for a channel since a time, not counting those held for a digest.
  countQueuedSince(channel: AlertChannel, since: Date): Promise<number>;
  // A held notification waits for the digest: all those held for a channel share one due time.
  queueNotifications(alertId: string, items: readonly IQueuedNotification[]): Promise<void>;
  moveCursor(to: string): Promise<void>;
}

export interface IAlertCreationRepository {
  runBatch<T>(work: (batch: IAlertCreationBatch) => Promise<T>): Promise<T>;
}

export const eventKey = (e: { id: string; eventTimeText: string }): string =>
  `${e.eventTimeText}|${e.id}`;
