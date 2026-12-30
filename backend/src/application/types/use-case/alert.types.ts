import type { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import type { AlertSource } from '../../../domain/enums/AlertSource.ts';
import type { AlertStatus } from '../../../domain/enums/AlertStatus.ts';
import type { AuditMetadata } from '../../../domain/types/audit.types.ts';
import type { AlertChannel, AlertLifecycleEvent } from '../../../domain/types/alert.types.ts';
import type { ITechniqueMatch } from '../../../domain/types/mitre.types.ts';
import type { IAlertNoticeContext } from './alert-settings.types.ts';
import type { ISecurityEvent } from './event.types.ts';

export interface IAlertCreationResult {
  batches: number;
  eventsRead: number;
  alertsCreated: number;
  alertsUpdated: number;
  eventsLinked: number;
  notificationsQueued: number;
}

export interface IAlertUser {
  id: string;
  name: string;
}

export interface IAlert {
  id: string;
  source: AlertSource;
  ruleId: string;
  ruleRef: string | null;
  // Set for SIEMple rules only.
  ruleName: string | null;
  groupKey: string | null;
  // Null for SIEMple rules, whose alerts may have no event either.
  ruleLevel: number | null;
  ruleDescription: string | null;
  severity: AlertSeverity;
  agentId: string | null;
  agentName: string | null;
  mitreIds: string[];
  count: number;
  firstSeen: string;
  lastSeen: string;
  lastEventId: string | null;
  lastEventTime: string | null;
  status: AlertStatus;
  assignee: IAlertUser | null;
  escalated: boolean;
  notifiedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface IAlertFilter {
  statuses: AlertStatus[];
  severities: AlertSeverity[];
  agentId?: string;
  ruleRef?: string;
  assigneeId?: string;
  unassigned?: boolean;
  escalated?: boolean;
  technique?: ITechniqueMatch;
  from: Date;
  // None: up to the newest.
  to?: Date;
}

export interface IAlertCursor {
  lastSeen: string;
  id: string;
}

export interface IAlertPage {
  items: IAlert[];
  nextCursor: string | null;
}

export interface IAlertSummary {
  open: Record<AlertSeverity, number>;
  openTotal: number;
  unassigned: number;
  escalated: number;
  assignedToMe: number;
}

// Open alerts of one severity on one agent; null for alerts that aren't about an agent.
export interface IAgentAlertCount {
  agentId: string | null;
  severity: AlertSeverity;
  count: number;
}

// Alerts with the same technique ids, as stored, and severity.
export interface IAlertTechniqueGroup {
  mitreIds: string[];
  severity: AlertSeverity;
  count: number;
}

export interface IAlertTechniqueCount {
  id: string;
  count: number;
  severities: Record<AlertSeverity, number>;
  subTechniques: { id: string; count: number }[];
}

// An alert with two techniques counts in both, so the counts can add up to more than total.
export interface IAlertTechniqueCounts {
  total: number;
  untagged: number;
  techniques: IAlertTechniqueCount[];
}

export interface IAlertNote {
  id: string;
  authorId: string | null;
  authorName: string;
  body: string;
  createdAt: string;
}

// event is null once the event has aged out of retention.
export interface IAlertEventLink {
  eventId: string;
  eventTime: string;
  event: ISecurityEvent | null;
}

export interface IAlertEventCursor {
  eventTime: string;
  id: string;
}

export interface IAlertEventPage {
  items: IAlertEventLink[];
  nextCursor: string | null;
}

export interface IAlertDetail {
  alert: IAlert;
  notes: IAlertNote[];
  events: IAlertEventPage;
}

export interface IAlertHistoryEntry {
  id: string;
  occurredAt: string;
  actorUsername: string | null;
  actorRole: string | null;
  action: string;
  metadata: AuditMetadata;
}

export interface IAlertAssignee {
  id: string;
  name: string;
  role: string;
  canWorkEscalated: boolean;
}

// A notification to queue with a change, in the same transaction.
export interface ILifecycleNotice {
  event: AlertLifecycleEvent;
  channels: readonly AlertChannel[];
  // Who did it. Only a new-alert notice that is re-sent late carries `resent`.
  context: Omit<IAlertNoticeContext, 'resent'>;
}

export interface IAlertPatch {
  status?: AlertStatus;
  assigneeId?: string | null;
  escalated?: true;
}
