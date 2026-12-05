// How many days of agent events to keep (EVENTS_RETENTION_DAYS).
export interface IEventRetentionConfig {
  retentionDays: number;
}

export interface IPartitionMaintenanceResult {
  // Days (YYYY-MM-DD) whose partition this run created or dropped.
  created: string[];
  dropped: string[];
}
