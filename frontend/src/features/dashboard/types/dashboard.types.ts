import type { AgentStatus } from '@/features/agents';
import type { Severity } from '@/lib/severity.ts';

export type AlertCounts = Record<Severity, number>;

export interface IOverviewPolicy {
  policyId: string;
  policyName: string;
  passed: number;
  failed: number;
  notApplicable: number;
  total: number;
  score: number | null;
  // Of this policy's last scan at least a week ago. Null when there is none.
  scoreWeekAgo: number | null;
  lastScanAt: string;
}

export interface IOverviewAgent {
  wazuhId: string;
  name: string;
  ip: string | null;
  osName: string | null;
  osPlatform: string | null;
  status: AgentStatus;
  lastKeepAliveAt: string | null;
  openAlerts: AlertCounts;
  events24h: number;
  // Null when there is no result, or none checked in the last 2 hours. The score is the lowest of
  // the policies, or null when none has one.
  sca: { score: number | null; checkedAt: string; policies: IOverviewPolicy[] } | null;
}

export interface IAgentOverview {
  generatedAt: string;
  status: { active: number; disconnected: number; pending: number; neverConnected: number };
  // Every open alert, including the otherOpenAlerts that belong to none of the agents below.
  openAlerts: AlertCounts;
  otherOpenAlerts: number;
  // There may be more agents than the API lists.
  listFull: boolean;
  // The ones that need attention first.
  agents: IOverviewAgent[];
}
