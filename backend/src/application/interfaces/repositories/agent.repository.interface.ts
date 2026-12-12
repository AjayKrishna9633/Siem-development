import type { IAgent } from '../../../domain/types/agent.types.ts';
import type { IAuditRecord } from './audit-log.repository.interface.ts';

export interface IAgentRepository {
  upsert(agent: IAgent): Promise<void>;
  // Whether a one-time link put this agent on the manager (its pending_agents row is kept after
  // it connects).
  installedWithLink(wazuhId: string): Promise<boolean>;
  // In one transaction: locks the agent's link row (if any) so the link sync can't touch it, runs
  // removeFromManager, then deletes that row (its link and stored key go with it), marks the
  // agents row removed and writes the audit row. If removeFromManager throws, nothing changes.
  // Events and file changes are never touched.
  remove(
    wazuhId: string,
    removeFromManager: () => Promise<void>,
    audit: (installedWithLink: boolean) => IAuditRecord,
  ): Promise<{ installedWithLink: boolean }>;
}
