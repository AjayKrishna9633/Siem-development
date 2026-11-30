import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type {
  IAgentInventory,
  IInventoryQuery,
} from '../../interfaces/services/agent-inventory.interface.ts';
import type { IGetAgentInventoryUseCase } from '../../interfaces/use-cases/agents.interface.ts';
import type { IGetAgentInventoryInput } from '../../dtos/agent/request/agent-request.dto.ts';
import type {
  IInventoryList,
  IInventoryResult,
} from '../../types/use-case/agent-inventory.types.ts';
import type { IInventoryPage } from '../../../domain/types/agent-inventory.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { assertPermission } from '../shared/access.ts';

const withPaging = <T>(page: IInventoryPage<T>, query: IInventoryQuery): IInventoryList<T> => ({
  ...page,
  limit: query.limit,
  offset: query.offset,
});

// One tab of the agent detail page, read live from Wazuh (cached briefly by the inventory adapter).
// Viewing is deliberately not audited: it changes nothing.
@injectable()
export class GetAgentInventoryUseCase implements IGetAgentInventoryUseCase {
  constructor(@inject(TYPES.AgentInventory) private readonly _inventory: IAgentInventory) {}

  async execute(input: IGetAgentInventoryInput): Promise<IInventoryResult> {
    assertPermission(input.actor, Permission.AGENTS_VIEW);
    const { wazuhId, query } = input;
    const inventory = this._inventory;

    switch (input.section) {
      case 'hardware':
        return { section: 'hardware', data: await inventory.getHardware(wazuhId) };
      case 'os':
        return { section: 'os', data: await inventory.getOs(wazuhId) };
      case 'network':
        return { section: 'network', data: await inventory.getNetwork(wazuhId) };
      case 'packages':
        return {
          section: 'packages',
          data: withPaging(await inventory.listPackages(wazuhId, query), query),
        };
      case 'ports':
        return {
          section: 'ports',
          data: withPaging(await inventory.listPorts(wazuhId, query), query),
        };
      case 'processes': {
        // Process memory is in a different unit on each OS, so the parser needs the family.
        const os = await inventory.getOs(wazuhId);
        const page = await inventory.listProcesses(wazuhId, query, os?.family ?? 'unknown');
        return { section: 'processes', data: withPaging(page, query) };
      }
      case 'hotfixes':
        return {
          section: 'hotfixes',
          data: withPaging(await inventory.listHotfixes(wazuhId, query), query),
        };
    }
  }
}
