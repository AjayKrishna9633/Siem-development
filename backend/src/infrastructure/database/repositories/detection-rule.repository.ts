import { injectable, inject } from 'inversify';
import type { DataSource, EntityManager } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { RuleSource } from '../../../domain/enums/DetectionRule.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import type { IRuleDefinition } from '../../../domain/types/detection-rule.types.ts';
import type { IAuditRecord } from '../../../application/interfaces/repositories/audit-log.repository.interface.ts';
import type { IDetectionRuleRepository } from '../../../application/interfaces/repositories/detection-rule.repository.interface.ts';
import type {
  IDetectionRule,
  RuleChange,
} from '../../../application/types/use-case/detection-rule.types.ts';
import { toDetectionRule } from '../mappers/detection-rule.mapper.ts';
import type { IDetectionRuleRow } from '../rows/detection-rule.row.ts';
import { insertAuditRecord } from './audit-log.repository.ts';

const SELECT_RULES = `
  SELECT r.id, r.name, r.description, r.type, r.source, r.conditions, r.group_by,
         r.threshold_count, r.window_minutes, r.severity, r.mitre_ids, r.enabled, r.builtin,
         r.archived_at, r.version, r.last_error, r.last_fired_at, r.created_at, r.updated_at,
         r.created_by, COALESCE(c.username, c.email) AS created_by_name,
         r.updated_by, COALESCE(u.username, u.email) AS updated_by_name,
         (SELECT count(*)::int FROM alerts a
           WHERE a.source = 'rule' AND a.rule_ref = r.id
             AND a.created_at >= now() - interval '24 hours') AS recent_alerts
    FROM detection_rules r
    LEFT JOIN users c ON c.id = r.created_by
    LEFT JOIN users u ON u.id = r.updated_by`;

// The newest row of each source. Audit rows are compared by (time, id), so the lowest id means
// "from this moment". clock_timestamp(), as now() is from before any wait for the rule's lock.
const NEWEST_EVENT = '(SELECT COALESCE(max(id), 0) FROM security_events)';
const NEWEST_AUDIT_AT = 'clock_timestamp()';
const LOWEST_UUID = `'00000000-0000-0000-0000-000000000000'::uuid`;

const isNameTaken = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  'constraint' in err &&
  err.constraint === 'UQ_detection_rules_name';

const definitionParams = (d: IRuleDefinition): unknown[] => [
  d.name,
  d.description,
  JSON.stringify(d.conditions),
  d.thresholdCount,
  d.windowMinutes,
  d.severity,
  d.mitreIds,
];

// Only the columns each change is about, never the whole row: the engine writes to it as well.
const save = async (
  tx: EntityManager,
  id: string,
  changedBy: string,
  change: RuleChange,
): Promise<void> => {
  const update = (sets: string, params: unknown[] = []) =>
    tx.query(
      `UPDATE detection_rules
          SET ${sets}, updated_by = $2, version = version + 1, updated_at = now()
        WHERE id = $1`,
      [id, changedBy, ...params],
    );
  switch (change.kind) {
    case 'edit':
      await update(
        `name = $3, description = $4, conditions = $5::jsonb, threshold_count = $6,
         window_minutes = $7, severity = $8, mitre_ids = $9`,
        definitionParams(change.definition),
      );
      return;
    case 'enable':
      await update(`enabled = true, last_error = NULL,
         last_event_id = CASE WHEN source = 'events' THEN ${NEWEST_EVENT} END,
         last_audit_at = CASE WHEN source = 'audit' THEN ${NEWEST_AUDIT_AT} END,
         last_audit_id = CASE WHEN source = 'audit' THEN ${LOWEST_UUID} END`);
      return;
    case 'disable':
      await update('enabled = false');
      return;
    case 'archive':
      await update('enabled = false, archived_at = now()');
  }
};

@injectable()
export class TypeOrmDetectionRuleRepository implements IDetectionRuleRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async list(archived: boolean): Promise<IDetectionRule[]> {
    const rows = await this._db.query<IDetectionRuleRow[]>(
      `${SELECT_RULES}
        WHERE (r.archived_at IS NOT NULL) = $1
        ORDER BY r.builtin DESC, lower(r.name), r.id`,
      [archived],
    );
    return rows.map(toDetectionRule);
  }

  findById(id: string): Promise<IDetectionRule | null> {
    return this.find(this._db.manager, id);
  }

  create(
    {
      definition,
      enabled,
      createdBy,
    }: { definition: IRuleDefinition; enabled: boolean; createdBy: string },
    limit: number,
    audit: (after: IDetectionRule) => IAuditRecord,
  ): Promise<IDetectionRule | null> {
    return this.write(async (tx) => {
      // One at a time, or two people could both take the last free place.
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext('detection_rules.create'))`);
      const [count] = await tx.query<{ n: number }[]>(
        'SELECT count(*)::int AS n FROM detection_rules WHERE archived_at IS NULL',
      );
      if ((count?.n ?? 0) >= limit) return null;
      const isEvents = definition.source === RuleSource.EVENTS;
      const [row] = await tx.query<{ id: string }[]>(
        `INSERT INTO detection_rules
           (name, description, conditions, threshold_count, window_minutes, severity, mitre_ids,
            type, source, group_by, enabled, created_by, updated_by, last_event_id, last_audit_at,
            last_audit_id)
         VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12,
                 ${isEvents ? NEWEST_EVENT : 'NULL'}, ${isEvents ? 'NULL' : NEWEST_AUDIT_AT},
                 ${isEvents ? 'NULL' : LOWEST_UUID})
         RETURNING id`,
        [
          ...definitionParams(definition),
          definition.type,
          definition.source,
          definition.groupBy,
          enabled,
          createdBy,
        ],
      );
      const after = row && (await this.find(tx, row.id));
      if (!after) throw new Error('Creating the rule returned nothing');
      await insertAuditRecord(tx, audit(after));
      return after;
    });
  }

  change(
    id: string,
    changedBy: string,
    decide: (before: IDetectionRule) => RuleChange | null,
    audit: (before: IDetectionRule, after: IDetectionRule) => IAuditRecord,
  ): Promise<IDetectionRule | null> {
    return this.write(async (tx) => {
      // Waits for an engine run on this rule to finish, so what is read next is current.
      await tx.query('SELECT 1 FROM detection_rules WHERE id = $1 FOR UPDATE', [id]);
      const before = await this.find(tx, id);
      if (!before) return null;
      const change = decide(before);
      if (!change) return before;
      await save(tx, id, changedBy, change);
      const after = await this.find(tx, id);
      if (!after) return null;
      await insertAuditRecord(tx, audit(before, after));
      return after;
    });
  }

  private async find(manager: EntityManager, id: string): Promise<IDetectionRule | null> {
    const [row] = await manager.query<IDetectionRuleRow[]>(`${SELECT_RULES} WHERE r.id = $1`, [id]);
    return row ? toDetectionRule(row) : null;
  }

  private async write<T>(work: (tx: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await this._db.transaction(work);
    } catch (err) {
      if (isNameTaken(err)) {
        throw new AppError(AppErrorCode.RULE_NAME_TAKEN, ErrorMessage.RULE_NAME_TAKEN);
      }
      throw err;
    }
  }
}
