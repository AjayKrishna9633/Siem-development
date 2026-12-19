export interface ISecurityEventRow {
  id: string;
  event_time: string;
  rule_id: string;
  rule_level: number;
  rule_description: string | null;
  rule_groups: string[];
  mitre_ids: string[];
  mitre_tactics: string[];
  agent_id: string;
  agent_name: string;
  agent_ip: string | null;
  src_ip: string | null;
  src_user: string | null;
  dst_user: string | null;
  location: string;
  decoder: string;
}

export interface ISecurityEventDetailRow extends ISecurityEventRow {
  received_at: string;
  manager_name: string;
  event: Record<string, unknown>;
}
