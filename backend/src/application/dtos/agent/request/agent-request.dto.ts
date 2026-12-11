import type { IActor } from '../../../types/use-case/actor.types.ts';
import type { AgentArch, AgentOs } from '../../../../domain/enums/AgentOs.ts';
import type { InventorySection } from '../../../types/use-case/agent-inventory.types.ts';
import type { IInventoryQuery } from '../../../interfaces/services/agent-inventory.interface.ts';

export interface IListAgentsInput {
  actor: IActor;
}

export interface IListAgentGroupsInput {
  actor: IActor;
}

export interface IGenerateEnrollCommandInput {
  actor: IActor;
  os: AgentOs;
  arch?: AgentArch;
  group: string;
  agentName?: string;
}

export interface ICheckEnrollmentInput {
  actor: IActor;
  agentName?: string;
  since: Date;
}

export interface ICreateEnrollmentLinkInput {
  actor: IActor;
  os: AgentOs;
  arch?: AgentArch;
  group: string;
  agentName: string;
}

export interface IListEnrollmentLinksInput {
  actor: IActor;
}

export interface IRemoveAgentInput {
  actor: IActor;
  wazuhId: string;
}

export interface IRevokeEnrollmentLinkInput {
  actor: IActor;
  id: string;
}

export interface IGetAgentInput {
  actor: IActor;
  wazuhId: string;
}

export interface IGetAgentInventoryInput {
  actor: IActor;
  wazuhId: string;
  section: InventorySection;
  // Used by the list sections only.
  query: IInventoryQuery;
}
