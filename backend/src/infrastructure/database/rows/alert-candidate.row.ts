export interface ICandidateRow {
  id: string;
  event_time: string;
  rule_id: string;
  rule_level: number;
  rule_description: string | null;
  agent_id: string;
  agent_name: string | null;
  mitre_ids: string[];
}
