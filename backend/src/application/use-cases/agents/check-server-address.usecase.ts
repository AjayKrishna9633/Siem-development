import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IHostReachability } from '../../interfaces/services/host-reachability.interface.ts';
import type { ICheckServerAddressUseCase } from '../../interfaces/use-cases/agents.interface.ts';
import type { IListAgentGroupsInput } from '../../dtos/agent/request/agent-request.dto.ts';
import type {
  IAgentEnrollmentConfig,
  IServerAddressCheck,
} from '../../types/use-case/agent.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { WAZUH_EVENTS_PORT } from '../../../shared/agent-install/wazuh-packages.ts';
import { assertPermission } from '../shared/access.ts';

// Every install command and link has WAZUH_PUBLIC_ADDRESS in it. If the server's IP address
// changes (a new DHCP lease, another network), that address goes stale and new agents point at
// nothing. The address is checked from here: it should accept connections on the agents' port.
@injectable()
export class CheckServerAddressUseCase implements ICheckServerAddressUseCase {
  constructor(
    @inject(TYPES.AgentEnrollmentConfig) private readonly _config: IAgentEnrollmentConfig,
    @inject(TYPES.HostReachability) private readonly _reachability: IHostReachability,
  ) {}

  async execute(input: IListAgentGroupsInput): Promise<IServerAddressCheck> {
    assertPermission(input.actor, Permission.AGENTS_MANAGE);

    const { publicAddress } = this._config;
    if (!publicAddress) return { address: null, port: WAZUH_EVENTS_PORT, reachable: null };
    return {
      address: publicAddress,
      port: WAZUH_EVENTS_PORT,
      reachable: await this._reachability.canConnect(publicAddress, WAZUH_EVENTS_PORT),
    };
  }
}
