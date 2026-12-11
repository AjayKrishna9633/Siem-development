import type { IFimFile, IFimScan, IFimWatchedPath } from '../../../domain/types/agent-fim.types.ts';
import type { IInventoryPage } from '../../../domain/types/agent-inventory.types.ts';

export interface IFimFileQuery {
  // 1 to INVENTORY_PAGE_MAX.
  limit: number;
  offset: number;
  // Part of a path.
  search?: string;
  // One exact path.
  file?: string;
}

// An agent's file integrity monitoring, read live from the Wazuh manager.
//
// Throws AppError(AGENT_NOT_FOUND) for an id Wazuh doesn't know, and
// AppError(AGENT_MANAGER_UNAVAILABLE) when the manager can't be reached. An agent that has never
// connected has no FIM data yet: the list is empty and the last scan null.
export interface IAgentFim {
  listFiles(wazuhId: string, query: IFimFileQuery): Promise<IInventoryPage<IFimFile>>;
  getLastScan(wazuhId: string): Promise<IFimScan | null>;
  // Starts a scan now. Throws AppError(AGENT_NOT_ACTIVE) when the agent isn't connected.
  startScan(wazuhId: string): Promise<void>;
  // The paths the agent watches and how, as it runs them now. Null when it isn't connected.
  getWatchedPaths(wazuhId: string): Promise<IFimWatchedPath[] | null>;
}
