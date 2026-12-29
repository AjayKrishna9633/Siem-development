import { injectable, inject } from 'inversify';
import type { DataSource, EntityManager } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type {
  IAlertNoteGuard,
  IAlertRepository,
  INewAlertNote,
} from '../../../application/interfaces/repositories/alert.repository.interface.ts';
import type { IAuditRecord } from '../../../application/interfaces/repositories/audit-log.repository.interface.ts';
import type {
  IAgentAlertCount,
  IAlert,
  IAlertCursor,
  IAlertEventCursor,
  IAlertEventLink,
  IAlertFilter,
  IAlertHistoryEntry,
  IAlertNote,
  IAlertPatch,
  IAlertSummary,
  IAlertTechniqueGroup,
  ILifecycleNotice,
} from '../../../application/types/use-case/alert.types.ts';
import { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import type { AlertSource } from '../../../domain/enums/AlertSource.ts';
import type { AlertStatus } from '../../../domain/enums/AlertStatus.ts';
import type { AuditMetadata } from '../../../domain/types/audit.types.ts';
import { insertAuditRecord } from './audit-log.repository.ts';
import { toEvent } from './security-event.repository.ts';
import type { ISecurityEventRow } from '../rows/security-event.row.ts';
import {
  ALERT_COLUMNS,
  ALERT_FROM,
  ALERT_HISTORY_SQL,
  ALERT_SUMMARY_SQL,
  NOTE_COLUMNS,
  OPEN_ALERTS_BY_AGENT_SQL,
  alertEventsSql,
  buildAlertPageQuery,
  buildAlertTechniquesQuery,
} from '../queries/alert.query.ts';
import type { AlertLinkRow, IAlertRow, INoteRow } from '../rows/alert.row.ts';

const toAlert = (r: IAlertRow): IAlert => ({
  id: r.id,
  source: r.source as AlertSource,
  ruleId: r.rule_id,
  ruleRef: r.rule_ref,
  ruleName: r.rule_name,
  groupKey: r.group_key,
  ruleLevel: r.rule_level,
  ruleDescription: r.rule_description,
  severity: r.severity as AlertSeverity,
  agentId: r.agent_id,
  agentName: r.agent_name,
  mitreIds: r.mitre_ids,
  count: r.count,
  firstSeen: r.first_seen,
  lastSeen: r.last_seen,
  lastEventId: r.last_event_id,
  lastEventTime: r.last_event_time,
  status: r.status as AlertStatus,
  assignee:
    r.assignee_id !== null ? { id: r.assignee_id, name: r.assignee_name ?? 'Unknown user' } : null,
  escalated: r.escalated,
  notifiedAt: r.notified_at,
  version: r.version,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toNote = (r: INoteRow): IAlertNote => ({
  id: r.id,
  authorId: r.author_id,
  authorName: r.author_name,
  body: r.body,
  createdAt: r.created_at,
});

const toLink = (r: AlertLinkRow): IAlertEventLink => ({
  eventId: r.link_id,
  eventTime: r.link_time,
  event: r.id === null ? null : toEvent(r as ISecurityEventRow),
});

const findAlert = async (db: DataSource | EntityManager, id: string): Promise<IAlert | null> => {
  const [row] = await db.query<IAlertRow[]>(
    `SELECT ${ALERT_COLUMNS} FROM ${ALERT_FROM} WHERE a.id = $1`,
    [id],
  );
  return row ? toAlert(row) : null;
};

// One row per channel for something that happened to an alert. $1 alert, $2 channels, $3 event,
// $4 who did it. It doesn't touch notified_at, which only the cooldown on new alerts reads.
export const QUEUE_LIFECYCLE_NOTICE_SQL = `
  INSERT INTO alert_notifications (alert_id, channel, event, context)
  SELECT $1, unnest($2::text[]), $3, $4::jsonb`;

@injectable()
export class PostgresAlertRepository implements IAlertRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async findPage(
    filter: IAlertFilter,
    cursor: IAlertCursor | null,
    limit: number,
  ): Promise<IAlert[]> {
    const query = buildAlertPageQuery(filter, cursor, limit);
    const rows = await this._db.query<IAlertRow[]>(query.sql, query.params);
    return rows.map(toAlert);
  }

  async countByTechniques(filter: IAlertFilter): Promise<IAlertTechniqueGroup[]> {
    const query = buildAlertTechniquesQuery(filter);
    const rows = await this._db.query<
      { mitre_ids: string[]; severity: AlertSeverity; count: number }[]
    >(query.sql, query.params);
    return rows.map((r) => ({ mitreIds: r.mitre_ids, severity: r.severity, count: r.count }));
  }

  async summary(userId: string): Promise<IAlertSummary> {
    const rows = await this._db.query<
      { severity: string; total: number; unassigned: number; escalated: number; mine: number }[]
    >(ALERT_SUMMARY_SQL, [userId]);
    const open: Record<AlertSeverity, number> = {
      [AlertSeverity.LOW]: 0,
      [AlertSeverity.MEDIUM]: 0,
      [AlertSeverity.HIGH]: 0,
      [AlertSeverity.CRITICAL]: 0,
    };
    const result: IAlertSummary = {
      open,
      openTotal: 0,
      unassigned: 0,
      escalated: 0,
      assignedToMe: 0,
    };
    for (const row of rows) {
      open[row.severity as AlertSeverity] = row.total;
      result.openTotal += row.total;
      result.unassigned += row.unassigned;
      result.escalated += row.escalated;
      result.assignedToMe += row.mine;
    }
    return result;
  }

  async countOpenByAgent(): Promise<IAgentAlertCount[]> {
    const rows =
      await this._db.query<{ agent_id: string | null; severity: AlertSeverity; count: number }[]>(
        OPEN_ALERTS_BY_AGENT_SQL,
      );
    return rows.map((r) => ({ agentId: r.agent_id, severity: r.severity, count: r.count }));
  }

  findById(id: string): Promise<IAlert | null> {
    return findAlert(this._db, id);
  }

  async findNotes(alertId: string): Promise<IAlertNote[]> {
    const rows = await this._db.query<INoteRow[]>(
      `SELECT ${NOTE_COLUMNS} FROM alert_notes WHERE alert_id = $1 ORDER BY created_at, id`,
      [alertId],
    );
    return rows.map(toNote);
  }

  async findEvents(
    alertId: string,
    cursor: IAlertEventCursor | null,
    limit: number,
  ): Promise<IAlertEventLink[]> {
    const params = cursor ? [alertId, cursor.eventTime, cursor.id, limit] : [alertId, limit];
    const rows = await this._db.query<AlertLinkRow[]>(alertEventsSql(cursor !== null), params);
    return rows.map(toLink);
  }

  async findHistory(alertId: string, limit: number): Promise<IAlertHistoryEntry[]> {
    const rows = await this._db.query<
      {
        id: string;
        occurred_at: string;
        actor_username: string | null;
        actor_role: string | null;
        action: string;
        metadata: AuditMetadata;
      }[]
    >(ALERT_HISTORY_SQL, [alertId, limit]);
    return rows.map((r) => ({
      id: r.id,
      occurredAt: r.occurred_at,
      actorUsername: r.actor_username,
      actorRole: r.actor_role,
      action: r.action,
      metadata: r.metadata,
    }));
  }

  async update(
    id: string,
    expectedVersion: number,
    patch: IAlertPatch,
    audit: (after: IAlert) => IAuditRecord,
    notice?: ILifecycleNotice,
  ): Promise<IAlert | null> {
    const sets: string[] = [];
    const params: unknown[] = [id, expectedVersion];
    if (patch.status !== undefined) {
      params.push(patch.status);
      sets.push(`status = $${params.length}`);
    }
    if (patch.assigneeId !== undefined) {
      params.push(patch.assigneeId);
      sets.push(`assignee_id = $${params.length}`);
    }
    if (patch.escalated) sets.push('escalated = true');
    if (sets.length === 0) throw new Error('An alert update needs at least one change');

    return this._db.transaction(async (manager) => {
      // TypeORM answers an UPDATE with [rows, rowCount].
      const [rows] = await manager.query<[{ id: string }[], number]>(
        `UPDATE alerts SET ${sets.join(', ')}, version = version + 1, updated_at = now()
          WHERE id = $1 AND version = $2
      RETURNING id`,
        params,
      );
      if (!rows[0]) return null;
      const after = await findAlert(manager, id);
      if (!after) return null;
      await insertAuditRecord(manager, audit(after));
      if (notice && notice.channels.length > 0) {
        await manager.query(QUEUE_LIFECYCLE_NOTICE_SQL, [
          id,
          [...notice.channels],
          notice.event,
          JSON.stringify(notice.context),
        ]);
      }
      return after;
    });
  }

  async addNote(
    alertId: string,
    note: INewAlertNote,
    guard: (state: IAlertNoteGuard) => void,
    audit: (note: IAlertNote) => IAuditRecord,
  ): Promise<IAlertNote | null> {
    return this._db.transaction(async (manager) => {
      const [state] = await manager.query<{ escalated: boolean; note_count: number }[]>(
        `SELECT escalated,
                (SELECT count(*)::int FROM alert_notes WHERE alert_id = $1) AS note_count
           FROM alerts WHERE id = $1
            FOR UPDATE`,
        [alertId],
      );
      if (!state) return null;
      guard({ escalated: state.escalated, noteCount: state.note_count });
      const [row] = await manager.query<INoteRow[]>(
        `INSERT INTO alert_notes (alert_id, author_id, author_name, body)
         VALUES ($1, $2, $3, $4)
      RETURNING ${NOTE_COLUMNS}`,
        [alertId, note.authorId, note.authorName, note.body],
      );
      if (!row) throw new Error('Inserting an alert note returned no row');
      const saved = toNote(row);
      await insertAuditRecord(manager, audit(saved));
      return saved;
    });
  }
}
