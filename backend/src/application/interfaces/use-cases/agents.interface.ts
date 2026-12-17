import type {
  ICheckEnrollmentInput,
  ICreateEnrollmentLinkInput,
  IListEnrollmentLinksInput,
  IRevokeEnrollmentLinkInput,
  IGenerateEnrollCommandInput,
  IListAgentGroupsInput,
  IListAgentsInput,
  IGetAgentInput,
  IRemoveAgentInput,
  IGetAgentInventoryInput,
} from '../../dtos/agent/request/agent-request.dto.ts';
import type { IAgent, IAgentDetail } from '../../../domain/types/agent.types.ts';
import type { IRemovedAgent } from '../../types/use-case/agent-removal.types.ts';
import type { IInventoryResult } from '../../types/use-case/agent-inventory.types.ts';
import type { IEnrollmentLinkSummary } from '../../../domain/types/pending-agent.types.ts';
import type {
  ISyncResult,
  ICreatedEnrollmentLink,
  IEnrollCommandResult,
  IEnrollmentCheckResult,
  IServerAddressCheck,
} from '../../types/use-case/agent.types.ts';

export interface IListAgentsUseCase {
  execute(input: IListAgentsInput): Promise<IAgent[]>;
}

export interface IListAgentGroupsUseCase {
  execute(input: IListAgentGroupsInput): Promise<string[]>;
}

export interface IGenerateEnrollCommandUseCase {
  execute(input: IGenerateEnrollCommandInput): Promise<IEnrollCommandResult>;
}

export interface ICheckServerAddressUseCase {
  execute(input: IListAgentGroupsInput): Promise<IServerAddressCheck>;
}

export interface ICheckEnrollmentUseCase {
  execute(input: ICheckEnrollmentInput): Promise<IEnrollmentCheckResult>;
}

export interface ICreateEnrollmentLinkUseCase {
  execute(input: ICreateEnrollmentLinkInput): Promise<ICreatedEnrollmentLink>;
}

export interface IListEnrollmentLinksUseCase {
  execute(input: IListEnrollmentLinksInput): Promise<IEnrollmentLinkSummary[]>;
}

export interface IRevokeEnrollmentLinkUseCase {
  execute(input: IRevokeEnrollmentLinkInput): Promise<void>;
}

export interface ISyncPendingAgentsUseCase {
  execute(): Promise<ISyncResult>;
}

export interface IReissueEnrollmentLinkUseCase {
  execute(input: IRevokeEnrollmentLinkInput): Promise<ICreatedEnrollmentLink>;
}

export interface IGetAgentUseCase {
  execute(input: IGetAgentInput): Promise<IAgentDetail>;
}

export interface IRemoveAgentUseCase {
  execute(input: IRemoveAgentInput): Promise<IRemovedAgent>;
}

export interface IGetAgentInventoryUseCase {
  execute(input: IGetAgentInventoryInput): Promise<IInventoryResult>;
}
