export interface IDueRow {
  id: string;
  channel: string;
  attempts: number;
  alert_id: string;
  severity: string;
  rule_id: string;
  rule_level: number;
  rule_description: string | null;
  agent_id: string | null;
  agent_name: string | null;
  count: number;
  mitre_ids: string[];
  first_seen: string;
}
