export interface IFimChangeRow {
  id: string;
  event_time: string;
  agent_id: string;
  agent_name: string;
  rule_id: string;
  rule_level: number;
  rule_description: string | null;
  mitre_ids: string[];
  event: Record<string, unknown>;
}
