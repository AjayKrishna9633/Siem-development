import type { IScaCheck, IScaPolicy, ScaResult } from '../../../domain/types/agent-sca.types.ts';
import type { IInventoryPage } from '../../../domain/types/agent-inventory.types.ts';

export interface IScaCheckQuery {
  // 1 to INVENTORY_PAGE_MAX.
  limit: number;
  offset: number;
  result?: ScaResult;
  // One check by its id, to open a linked check that is not on the current page. Sent to Wazuh
  // as `q=id=<n>`; only a whole number gets there.
  id?: number;
  // Part of a title, description, rationale, remediation or target (Wazuh's `search`).
  search?: string;
}

// An agent's SCA results, read live from the Wazuh manager. Wazuh keeps the last results of an
// agent that is disconnected or pending, so those are returned as they are: the caller decides
// whether to call them stale.
//
// Throws AppError(AGENT_NOT_FOUND) for an id Wazuh doesn't know (or the manager's own id),
// AppError(SCA_POLICY_NOT_FOUND) from listChecks for a policy the agent doesn't have, and
// AppError(AGENT_MANAGER_UNAVAILABLE) when the manager can't be reached. An agent that has never
// connected has no SCA data yet: listPolicies answers an empty list.
export interface IAgentSca {
  listPolicies(wazuhId: string): Promise<IScaPolicy[]>;
  // A policy the agent has with no checks gives an empty page.
  listChecks(
    wazuhId: string,
    policyId: string,
    query: IScaCheckQuery,
  ): Promise<IInventoryPage<IScaCheck>>;
}
