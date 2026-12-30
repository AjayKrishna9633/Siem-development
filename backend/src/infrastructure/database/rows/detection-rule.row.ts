export interface ILockedRuleRow {
  id: string;
  name: string;
  description: string | null;
  type: string;
  source: string;
  conditions: unknown;
  group_by: string;
  threshold_count: number | null;
  window_minutes: number | null;
  severity: string;
  mitre_ids: string[];
  last_error: string | null;
}

export interface IRuleHitRow {
  id: string;
  at: string;
  key: string;
  agent_id: string | null;
  agent_name: string | null;
  location: string;
}

export interface IPreviewPeriodRow {
  since: string;
  until: string;
  covered_from: string;
  // Event ids; null for audit rows, and when no event is that recent.
  after: string | null;
  up_to: string | null;
}

export interface IRuleOpenAlertRow {
  id: string;
  key: string;
  agent_id: string | null;
  first_seen: string;
  last_seen: string;
}

export interface IDetectionRuleRow extends ILockedRuleRow {
  enabled: boolean;
  builtin: boolean;
  archived_at: Date | null;
  version: number;
  last_fired_at: Date | null;
  recent_alerts: number;
  created_by: string | null;
  created_by_name: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
  created_at: Date;
  updated_at: Date;
}
