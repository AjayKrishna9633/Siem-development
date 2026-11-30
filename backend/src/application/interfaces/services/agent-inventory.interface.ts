import type {
  IAgentHardware,
  IAgentNetwork,
  IAgentOs,
  IAgentProcess,
  IHotfix,
  IInstalledPackage,
  IInventoryPage,
  IOpenPort,
  OsFamily,
} from '../../../domain/types/agent-inventory.types.ts';

export const INVENTORY_PAGE_MAX = 100;

export interface IInventoryQuery {
  // 1 to INVENTORY_PAGE_MAX.
  limit: number;
  offset: number;
  // Free text, matched by Wazuh against every field.
  search?: string;
}

// An agent's syscollector inventory, read live from the Wazuh manager.
//
// Every method throws AppError(AGENT_NOT_FOUND) for an id Wazuh doesn't know (or the manager's own
// 000), and AppError(AGENT_MANAGER_UNAVAILABLE) when the manager can't be reached or answers
// unexpectedly. An agent that has never connected has no inventory yet: getters return null and
// lists come back empty.
export interface IAgentInventory {
  getHardware(wazuhId: string): Promise<IAgentHardware | null>;
  getOs(wazuhId: string): Promise<IAgentOs | null>;
  getNetwork(wazuhId: string): Promise<IAgentNetwork>;
  listPackages(wazuhId: string, query: IInventoryQuery): Promise<IInventoryPage<IInstalledPackage>>;
  listPorts(wazuhId: string, query: IInventoryQuery): Promise<IInventoryPage<IOpenPort>>;
  // Process memory comes in a different unit on each OS: pass getOs()'s family.
  listProcesses(
    wazuhId: string,
    query: IInventoryQuery,
    family: OsFamily,
  ): Promise<IInventoryPage<IAgentProcess>>;
  // Windows only; always empty on Linux and macOS.
  listHotfixes(wazuhId: string, query: IInventoryQuery): Promise<IInventoryPage<IHotfix>>;
}
