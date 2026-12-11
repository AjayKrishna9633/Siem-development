import type { AgentStatus } from '../enums/AgentStatus.ts';

export interface IAgent {
  wazuhId: string;
  name: string;
  ip: string | null;
  status: AgentStatus;
  osName: string | null;
  osPlatform: string | null;
  osVersion: string | null;
  version: string | null;
  groups: string[];
  registeredAt: Date | null;
  lastKeepAliveAt: Date | null;
}

// The detail page's agent: what Wazuh reports, plus whether SIEMple installed it from a one-time
// link (enrollment switched off, so it can't register again by itself after removal).
export interface IAgentDetail extends IAgent {
  installedWithLink: boolean;
}
