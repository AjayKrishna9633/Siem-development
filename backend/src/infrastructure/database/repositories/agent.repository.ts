import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type { IAgentRepository } from '../../../application/interfaces/repositories/agent.repository.interface.ts';
import type { IAuditRecord } from '../../../application/interfaces/repositories/audit-log.repository.interface.ts';
import type { IAgent } from '../../../domain/types/agent.types.ts';
import { AgentModel } from '../models/agent.model.ts';
import { insertAuditRecord } from './audit-log.repository.ts';

const UPDATED_COLUMNS = [
  'name',
  'ip',
  'status',
  'os_name',
  'os_platform',
  'os_version',
  'version',
  'groups',
  'registered_at',
  'last_keepalive_at',
  'removed_at',
];

@injectable()
export class TypeOrmAgentRepository implements IAgentRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async upsert(agent: IAgent): Promise<void> {
    await this._db
      .createQueryBuilder()
      .insert()
      .into(AgentModel)
      .values({ ...agent, removedAt: null })
      .orUpdate([...UPDATED_COLUMNS, 'updated_at'], ['wazuh_id'])
      .updateEntity(false)
      .execute();
  }

  async installedWithLink(wazuhId: string): Promise<boolean> {
    const rows = await this._db.query<unknown[]>(
      `SELECT 1 FROM pending_agents WHERE wazuh_agent_id = $1 LIMIT 1`,
      [wazuhId],
    );
    return rows.length > 0;
  }

  async remove(
    wazuhId: string,
    removeFromManager: () => Promise<void>,
    audit: (installedWithLink: boolean) => IAuditRecord,
  ): Promise<{ installedWithLink: boolean }> {
    return this._db.transaction(async (manager) => {
      // Held until the end, so the link sync (FOR UPDATE SKIP LOCKED) leaves the row alone.
      const link = await manager.query<{ id: string }[]>(
        `SELECT id FROM pending_agents WHERE wazuh_agent_id = $1 FOR UPDATE`,
        [wazuhId],
      );
      const installedWithLink = link.length > 0;

      await removeFromManager();

      // The link and the stored (now useless) key go with the row (ON DELETE CASCADE).
      if (installedWithLink) {
        await manager.query(`DELETE FROM pending_agents WHERE wazuh_agent_id = $1`, [wazuhId]);
      }
      // Kept, not deleted: what SIEMple knew about the agent stays, marked removed.
      await manager.query(
        `UPDATE agents SET removed_at = now(), updated_at = now() WHERE wazuh_id = $1`,
        [wazuhId],
      );
      await insertAuditRecord(manager, audit(installedWithLink));
      return { installedWithLink };
    });
  }
}
