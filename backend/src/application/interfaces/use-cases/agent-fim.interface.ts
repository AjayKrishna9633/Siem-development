import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IFimFileQuery } from '../services/agent-fim.interface.ts';
import type {
  IFimCapabilities,
  IFimFile,
  IFimScan,
} from '../../../domain/types/agent-fim.types.ts';
import type { IInventoryList } from '../../types/use-case/agent-inventory.types.ts';

export interface IListAgentFimFilesUseCase {
  execute(input: {
    actor: IActor;
    wazuhId: string;
    query: IFimFileQuery;
  }): Promise<IInventoryList<IFimFile>>;
}

export interface IGetAgentFimScanUseCase {
  execute(input: { actor: IActor; wazuhId: string }): Promise<IFimScan | null>;
}

export interface IGetAgentFimCapabilitiesUseCase {
  execute(input: { actor: IActor; wazuhId: string }): Promise<IFimCapabilities>;
}

export interface IStartAgentFimScanUseCase {
  execute(input: { actor: IActor; wazuhId: string }): Promise<void>;
}
