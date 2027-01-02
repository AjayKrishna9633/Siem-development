import { injectable, inject } from 'inversify';
import type { DataSource, EntityManager } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import type { ISavedHuntContents } from '../../../domain/types/saved-hunt.types.ts';
import type { IAuditRecord } from '../../../application/interfaces/repositories/audit-log.repository.interface.ts';
import type { ISavedHuntRepository } from '../../../application/interfaces/repositories/saved-hunt.repository.interface.ts';
import type { ISavedHunt } from '../../../application/types/use-case/saved-hunt.types.ts';
import { toSavedHunt } from '../mappers/saved-hunt.mapper.ts';
import type { ISavedHuntRow } from '../rows/saved-hunt.row.ts';
import { insertAuditRecord } from './audit-log.repository.ts';

// $1 is who is asking. There is no way to read a hunt without it.
const VISIBLE_HUNTS = `
  SELECT h.id, h.owner_id, COALESCE(u.username, u.email) AS owner_name, h.name, h.conditions, h.q,
         h.range, h.shared, h.created_at, h.updated_at
    FROM saved_hunts h
    JOIN users u ON u.id = h.owner_id
   WHERE (h.owner_id = $1 OR h.shared)`;

const isNameTaken = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  'constraint' in err &&
  err.constraint === 'UQ_saved_hunts_owner_name';

const params = (c: ISavedHuntContents): unknown[] => [
  c.name,
  JSON.stringify(c.conditions),
  c.q,
  c.range,
  c.shared,
];

@injectable()
export class TypeOrmSavedHuntRepository implements ISavedHuntRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async listFor(userId: string): Promise<ISavedHunt[]> {
    const rows = await this._db.query<ISavedHuntRow[]>(
      `${VISIBLE_HUNTS} ORDER BY lower(h.name), h.id`,
      [userId],
    );
    return rows.map(toSavedHunt);
  }

  create(
    ownerId: string,
    contents: ISavedHuntContents,
    limit: number,
    audit: (after: ISavedHunt) => IAuditRecord,
  ): Promise<ISavedHunt | null> {
    return this.write(async (tx) => {
      // One at a time per person, or two requests could both take the last free place.
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext('saved_hunts.create'), hashtext($1))`, [
        ownerId,
      ]);
      const [count] = await tx.query<{ n: number }[]>(
        'SELECT count(*)::int AS n FROM saved_hunts WHERE owner_id = $1',
        [ownerId],
      );
      if ((count?.n ?? 0) >= limit) return null;
      const [row] = await tx.query<{ id: string }[]>(
        `INSERT INTO saved_hunts (name, conditions, q, range, shared, owner_id)
         VALUES ($1, $2::jsonb, $3, $4, $5, $6)
         RETURNING id`,
        [...params(contents), ownerId],
      );
      const after = row && (await this.lock(tx, row.id, ownerId));
      if (!after) throw new Error('Saving the hunt returned nothing');
      await insertAuditRecord(tx, audit(after));
      return after;
    });
  }

  change(
    id: string,
    userId: string,
    decide: (before: ISavedHunt) => ISavedHuntContents | null,
    audit: (before: ISavedHunt, after: ISavedHunt) => IAuditRecord,
  ): Promise<ISavedHunt | null> {
    return this.write(async (tx) => {
      const before = await this.lock(tx, id, userId);
      if (!before) return null;
      const contents = decide(before);
      if (!contents) return before;
      const [[row]] = await tx.query<[{ updated_at: Date }[], number]>(
        `UPDATE saved_hunts
            SET name = $2, conditions = $3::jsonb, q = $4, range = $5, shared = $6,
                updated_at = now()
          WHERE id = $1
        RETURNING updated_at`,
        [id, ...params(contents)],
      );
      if (!row) throw new Error('Changing the hunt returned nothing');
      // Not read again: whoever stopped sharing it can no longer see it.
      const after = { ...before, ...contents, updatedAt: row.updated_at };
      await insertAuditRecord(tx, audit(before, after));
      return after;
    });
  }

  delete(
    id: string,
    userId: string,
    check: (before: ISavedHunt) => void,
    audit: (before: ISavedHunt) => IAuditRecord,
  ): Promise<boolean> {
    return this.write(async (tx) => {
      const before = await this.lock(tx, id, userId);
      if (!before) return false;
      check(before);
      await tx.query('DELETE FROM saved_hunts WHERE id = $1', [id]);
      await insertAuditRecord(tx, audit(before));
      return true;
    });
  }

  private async lock(tx: EntityManager, id: string, userId: string): Promise<ISavedHunt | null> {
    const [row] = await tx.query<ISavedHuntRow[]>(
      `${VISIBLE_HUNTS} AND h.id = $2 FOR UPDATE OF h`,
      [userId, id],
    );
    return row ? toSavedHunt(row) : null;
  }

  private async write<T>(work: (tx: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await this._db.transaction(work);
    } catch (err) {
      if (isNameTaken(err)) {
        throw new AppError(AppErrorCode.SAVED_HUNT_NAME_TAKEN, ErrorMessage.SAVED_HUNT_NAME_TAKEN);
      }
      throw err;
    }
  }
}
