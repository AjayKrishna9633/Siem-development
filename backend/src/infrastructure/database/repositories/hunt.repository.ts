import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import type { IHuntRepository } from '../../../application/interfaces/repositories/hunt.repository.interface.ts';
import type {
  IEventCursor,
  ISecurityEvent,
} from '../../../application/types/use-case/event.types.ts';
import type { IHuntFilter } from '../../../application/types/use-case/hunt.types.ts';
import TYPES from '../../../domain/constants/types.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { isStatementTimeout } from '../pg-errors.ts';
import { buildHuntWhere } from '../queries/hunt.query.ts';
import type { ISecurityEventRow } from '../rows/security-event.row.ts';
import { LIST_COLUMNS, toEvent } from './security-event.repository.ts';

@injectable()
export class PostgresHuntRepository implements IHuntRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async findPage(
    filter: IHuntFilter,
    cursor: IEventCursor | null,
    limit: number,
    timeoutMs: number,
  ): Promise<ISecurityEvent[]> {
    const { sql, params } = buildHuntWhere(filter, cursor);
    try {
      const rows = await this._db.transaction(async (tx) => {
        await tx.query('SET TRANSACTION READ ONLY');
        await tx.query(`SET LOCAL statement_timeout = ${timeoutMs}`);
        return tx.query<ISecurityEventRow[]>(
          `SELECT ${LIST_COLUMNS}
             FROM security_events e
             ${sql}
            ORDER BY e.event_time DESC, e.id DESC
            LIMIT $${params.length + 1}`,
          [...params, limit],
        );
      });
      return rows.map(toEvent);
    } catch (err) {
      if (isStatementTimeout(err)) {
        throw new AppError(AppErrorCode.HUNT_TIMEOUT, ErrorMessage.HUNT_TIMEOUT);
      }
      throw err;
    }
  }
}
