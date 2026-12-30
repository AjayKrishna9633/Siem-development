import type { Severity } from '@/lib/severity.ts';
import type { IEvent } from '@/features/events/types/event.types.ts';

export type AlertStatus = 'new' | 'acknowledged' | 'investigating' | 'resolved' | 'false_positive';

// One alert as GET /api/alerts lists it.
export interface IAlert {
  id: string;
  source: 'wazuh' | 'rule';
  rule: {
    id: string;
    ref: string | null;
    // A SIEMple rule has a name and no level; a Wazuh rule the reverse.
    name: string | null;
    level: number | null;
    description: string | null;
    mitre: string[];
  };
  severity: Severity;
  agent: { id: string | null; name: string | null };
  // What a SIEMple rule grouped on, e.g. a source IP.
  groupKey: string | null;
  count: number;
  firstSeen: string;
  lastSeen: string;
  lastEvent: { id: string; time: string } | null;
  status: AlertStatus;
  assignee: { id: string; name: string } | null;
  escalated: boolean;
  notifiedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface IAlertPage {
  items: IAlert[];
  nextCursor: string | null;
}

export interface IAlertNote {
  id: string;
  author: { id: string | null; name: string };
  body: string;
  createdAt: string;
}

// event is null once the event aged out of retention.
export interface IAlertEventLink {
  id: string;
  time: string;
  expired: boolean;
  event: IEvent | null;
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

export interface IAlertSummary {
  open: Record<Severity, number>;
  openTotal: number;
  unassigned: number;
  escalated: number;
  assignedToMe: number;
}

export interface IAlertHistoryEntry {
  id: string;
  occurredAt: string;
  actorUsername: string | null;
  actorRole: string | null;
  action: string;
  metadata: Record<string, unknown>;
}

export interface IAlertAssignee {
  id: string;
  name: string;
  role: string;
  canWorkEscalated: boolean;
}

export type AlertStatusFilter = 'open' | 'closed' | 'all' | AlertStatus;
export type AlertOwnerFilter = 'everyone' | 'mine' | 'unassigned';
export type AlertRange = '7d' | '30d' | '90d';

// What the page's filters hold (and the URL keeps).
export interface IAlertFilters {
  status: AlertStatusFilter;
  severity?: Severity;
  agentId?: string;
  owner: AlertOwnerFilter;
  escalated?: boolean;
  // A MITRE technique id; a main technique includes its sub-techniques.
  technique?: string;
  // One of SIEMple's detection rules, not a Wazuh rule.
  ruleId?: string;
  range: AlertRange;
}

// What the API takes.
export interface IAlertQuery {
  status?: string;
  severity?: Severity;
  agentId?: string;
  mine?: boolean;
  unassigned?: boolean;
  escalated?: boolean;
  mitre?: string;
  rule?: string;
  from: string;
}

export interface IAlertListParams extends IAlertQuery {
  limit: number;
  cursor?: string;
}
