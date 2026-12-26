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

export interface IRuleOpenAlertRow {
  id: string;
  key: string;
  agent_id: string | null;
  first_seen: string;
  last_seen: string;
}
