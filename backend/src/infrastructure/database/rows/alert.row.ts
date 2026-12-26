import type { ISecurityEventRow } from './security-event.row.ts';

export interface IAlertRow {
  id: string;
  source: string;
  rule_id: string;
  rule_ref: string | null;
  rule_name: string | null;
  group_key: string | null;
  rule_level: number | null;
  rule_description: string | null;
  severity: string;
  agent_id: string | null;
  agent_name: string | null;
  mitre_ids: string[];
  count: number;
  first_seen: string;
  last_seen: string;
  last_event_id: string | null;
  last_event_time: string | null;
  status: string;
  assignee_id: string | null;
  assignee_name: string | null;
  escalated: boolean;
  notified_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface INoteRow {
  id: string;
  author_id: string | null;
  author_name: string;
  body: string;
  created_at: string;
}

export type AlertLinkRow = { link_id: string; link_time: string } & {
  [K in keyof ISecurityEventRow]: ISecurityEventRow[K] | null;
};
