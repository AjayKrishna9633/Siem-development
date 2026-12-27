// How many days of agent events to keep (EVENTS_RETENTION_DAYS).
export interface IEventRetentionConfig {
  retentionDays: number;
}

export interface IPartitionMaintenanceResult {
  // Days (YYYY-MM-DD) whose partition this run created or dropped.
  created: string[];
  dropped: string[];
  alertLinksPurged: number;
}

// Filters for the events list. from and to are always set by the use case.
export interface IEventFilter {
  from: Date;
  // None: up to the newest.
  to?: Date;
  agentId?: string;
  minLevel?: number;
  ruleId?: string;
  group?: string;
  mitre?: string;
  q?: string;
}

// The last row of a page: its time (as text, to keep microseconds) and id.
export interface IEventCursor {
  eventTime: string;
  id: string;
}

// One agent event as lists show it.
export interface ISecurityEvent {
  // A bigint, kept as a string.
  id: string;
  eventTime: string;
  ruleId: string;
  ruleLevel: number;
  ruleDescription: string | null;
  ruleGroups: string[];
  mitreIds: string[];
  mitreTactics: string[];
  agentId: string;
  agentName: string;
  agentIp: string | null;
  srcIp: string | null;
  srcUser: string | null;
  dstUser: string | null;
  location: string;
  decoder: string;
}

// One event with everything: when SIEMple stored it, the manager, and the whole Wazuh alert.
export interface ISecurityEventDetail extends ISecurityEvent {
  receivedAt: string;
  managerName: string;
  event: Record<string, unknown>;
}

export interface IEventPage {
  items: ISecurityEvent[];
  nextCursor: string | null;
}
