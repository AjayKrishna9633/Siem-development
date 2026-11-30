import type {
  IAgentHardware,
  IAgentNetwork,
  IAgentOs,
  IAgentProcess,
  IHotfix,
  IInstalledPackage,
  IInventoryPage,
  IOpenPort,
} from '../../../domain/types/agent-inventory.types.ts';

// One per tab on the agent detail page.
export const INVENTORY_SECTIONS = [
  'hardware',
  'os',
  'network',
  'packages',
  'ports',
  'processes',
  'hotfixes',
] as const;
export type InventorySection = (typeof INVENTORY_SECTIONS)[number];

// A page of a list section, with the paging it was asked for so the client can show "51-100 of 2116".
export interface IInventoryList<T> extends IInventoryPage<T> {
  limit: number;
  offset: number;
}

// hardware and os are null for an agent that has never connected (no inventory yet).
export type IInventoryResult =
  | { section: 'hardware'; data: IAgentHardware | null }
  | { section: 'os'; data: IAgentOs | null }
  | { section: 'network'; data: IAgentNetwork }
  | { section: 'packages'; data: IInventoryList<IInstalledPackage> }
  | { section: 'ports'; data: IInventoryList<IOpenPort> }
  | { section: 'processes'; data: IInventoryList<IAgentProcess> }
  | { section: 'hotfixes'; data: IInventoryList<IHotfix> };
