import type { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import type { IAgent } from '../../../domain/types/agent.types.ts';
import type { ICurrentScaScore } from '../../../domain/types/agent-sca.types.ts';

export type AlertCounts = Record<AlertSeverity, number>;

export interface IAgentOverviewSca {
  // The lowest of its policies: an average would hide a bad one. Null when none has a score.
  score: number | null;
  // When SIEMple last saw these results.
  checkedAt: Date;
  policies: Omit<ICurrentScaScore, 'agentId' | 'checkedAt'>[];
}

export interface IAgentOverviewRow extends Pick<
  IAgent,
  'wazuhId' | 'name' | 'ip' | 'osName' | 'osPlatform' | 'status' | 'lastKeepAliveAt'
> {
  openAlerts: AlertCounts;
  events24h: number;
  // Null when there is no result, or none checked recently.
  sca: IAgentOverviewSca | null;
}

export interface IAgentOverview {
  generatedAt: Date;
  status: { active: number; disconnected: number; pending: number; neverConnected: number };
  // Every open alert, as on the Alerts page.
  openAlerts: AlertCounts;
  // Those among them that belong to none of the agents below: the Wazuh manager's own, a removed
  // agent's, or a detection rule's that groups by address or user.
  otherOpenAlerts: number;
  // The agent list reached its limit, so agents may be missing.
  listFull: boolean;
  // The ones that need attention first.
  agents: IAgentOverviewRow[];
}
