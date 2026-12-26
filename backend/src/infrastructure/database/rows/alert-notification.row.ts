export interface IDueRow {
  id: string;
  channel: string;
  attempts: number;
  event: string;
  created_at: Date;
  context: Record<string, string | null> | null;
  alert_id: string;
  severity: string;
  rule_id: string;
  rule_name: string | null;
  group_key: string | null;
  rule_level: number | null;
  rule_description: string | null;
  agent_id: string | null;
  agent_name: string | null;
  count: number;
  mitre_ids: string[];
  first_seen: string;
}

export interface IDeliveryTotalsRow {
  channel: string;
  sent: string;
  failed: string;
  retrying: string;
  held: string;
  last_sent_at: Date | null;
  last_failed_at: Date | null;
  last_error: string | null;
}

export interface IFailureRow {
  id: string;
  alert_id: string;
  channel: string;
  attempts: number;
  failed_at: Date;
  last_error: string | null;
}
