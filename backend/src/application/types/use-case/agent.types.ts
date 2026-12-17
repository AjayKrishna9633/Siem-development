import type { AgentArch, AgentOs } from '../../../domain/enums/AgentOs.ts';
import type { IAgent } from '../../../domain/types/agent.types.ts';

export interface IAgentEnrollmentConfig {
  publicAddress: string | undefined;
  enrollmentPassword: string | undefined;
  fallbackAgentVersion: string;
}

export interface IEnrollCommandResult {
  os: AgentOs;
  arch: AgentArch | null;
  command: string;
  maskedCommand: string;
  managerAddress: string;
  ports: number[];
  agentVersion: string;
  group: string;
  agentName: string | null;
  requirements: string[];
  connectivityCheck: string;
  generatedAt: Date;
}

export interface IServerAddressCheck {
  // WAZUH_PUBLIC_ADDRESS, or null when it isn't set.
  address: string | null;
  // The port agents connect to.
  port: number;
  // Whether the address accepts connections on that port; null when there is no address.
  reachable: boolean | null;
}

export interface IEnrollmentCheckResult {
  found: boolean;
  agent?: IAgent;
}

export interface IEnrollmentLinkConfig {
  // Where agents reach the enrollment service, e.g. https://192.168.1.20:8443.
  publicUrl: string | undefined;
  // Where the installed agent reaches the manager (WAZUH_PUBLIC_ADDRESS).
  managerAddress: string | undefined;
  fallbackAgentVersion: string;
  // SHA-256 fingerprint of the enrollment service's certificate (AA:BB:...), or null when it
  // can't be read. Shown with each new link, so the browser's warning can be checked.
  certificateFingerprint: () => string | null;
}

// Returned once, when the link is made: the URL holds the only copy of the token.
export interface ICreatedEnrollmentLink {
  id: string;
  url: string;
  expiresAt: Date;
  name: string;
  group: string;
  os: AgentOs;
  arch: AgentArch | null;
  wazuhAgentId: string;
  agentVersion: string;
  certificateFingerprint: string | null;
}

export interface ISyncResult {
  checked: number;
  connected: number;
  expired: number;
  // Expired, but Wazuh wouldn't remove it: left pending for the next tick.
  removalFailed: number;
  // Expired, but over this tick's removal limit: handled on a later tick.
  deferred: number;
  // Locked by a revoke, or changed by another tick in the meantime.
  skipped: number;
  managerUnavailable: boolean;
}
