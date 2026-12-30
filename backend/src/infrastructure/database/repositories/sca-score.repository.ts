import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type { IScaScoreRepository } from '../../../application/interfaces/repositories/sca-score.repository.interface.ts';
import type {
  ICurrentScaScore,
  IScaScore,
  IScaScoreHistory,
} from '../../../domain/types/agent-sca.types.ts';

interface ICurrentScaScoreRow {
  agent_id: string;
  policy_id: string;
  policy_name: string;
  passed: number;
  failed: number;
  not_applicable: number;
  total: number;
  score: number | null;
  last_scan_at: Date;
  checked_at: Date;
  score_week_ago: number | null;
}

type IScorePointRow = Omit<
  ICurrentScaScoreRow,
  'agent_id' | 'policy_id' | 'policy_name' | 'score' | 'score_week_ago'
> & { score: number };

const POINT_COLUMNS = 'last_scan_at, checked_at, score, passed, failed, not_applicable, total';

@injectable()
export class PostgresScaScoreRepository implements IScaScoreRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async save(agentId: string, scores: readonly IScaScore[], checkedAt: Date): Promise<void> {
    if (scores.length === 0) return;
    await this._db.query(
      `INSERT INTO sca_scores (agent_id, checked_at, policy_id, policy_name, last_scan_at,
                               passed, failed, not_applicable, total, score)
       SELECT $1, $2, * FROM unnest($3::text[], $4::text[], $5::timestamptz[],
                                    $6::int[], $7::int[], $8::int[], $9::int[], $10::smallint[])
       ON CONFLICT (agent_id, policy_id, last_scan_at) DO UPDATE
         SET checked_at = EXCLUDED.checked_at, policy_name = EXCLUDED.policy_name,
             passed = EXCLUDED.passed, failed = EXCLUDED.failed,
             not_applicable = EXCLUDED.not_applicable, total = EXCLUDED.total,
             score = EXCLUDED.score`,
      [
        agentId,
        checkedAt,
        scores.map((s) => s.policyId),
        scores.map((s) => s.policyName),
        scores.map((s) => s.lastScanAt),
        scores.map((s) => s.passed),
        scores.map((s) => s.failed),
        scores.map((s) => s.notApplicable),
        scores.map((s) => s.total),
        scores.map((s) => s.score),
      ],
    );
  }

  async findCurrent(since: Date, weekAgo: Date): Promise<ICurrentScaScore[]> {
    const rows = await this._db.query<ICurrentScaScoreRow[]>(
      `SELECT s.agent_id, s.policy_id, s.policy_name, s.passed, s.failed, s.not_applicable, s.total,
              s.score, s.last_scan_at, s.checked_at, old.score AS score_week_ago
         FROM (SELECT *, max(checked_at) OVER (PARTITION BY agent_id) AS newest
                 FROM sca_scores WHERE checked_at >= $1) s
         LEFT JOIN LATERAL
              (SELECT score FROM sca_scores
                WHERE agent_id = s.agent_id AND policy_id = s.policy_id
                  AND last_scan_at <= $2 AND score IS NOT NULL
                ORDER BY last_scan_at DESC LIMIT 1) old ON true
        WHERE s.checked_at = s.newest
        ORDER BY s.agent_id, s.policy_id`,
      [since, weekAgo],
    );
    return rows.map((r) => ({
      agentId: r.agent_id,
      policyId: r.policy_id,
      policyName: r.policy_name,
      passed: r.passed,
      failed: r.failed,
      notApplicable: r.not_applicable,
      total: r.total,
      score: r.score,
      lastScanAt: r.last_scan_at,
      checkedAt: r.checked_at,
      scoreWeekAgo: r.score_week_ago,
    }));
  }

  async findHistory(agentId: string, policyId: string, from: Date): Promise<IScaScoreHistory> {
    const rows = await this._db.query<IScorePointRow[]>(
      `SELECT ${POINT_COLUMNS} FROM (
         (SELECT ${POINT_COLUMNS} FROM sca_scores
           WHERE agent_id = $1 AND policy_id = $2 AND last_scan_at < $3 AND score IS NOT NULL
           ORDER BY last_scan_at DESC LIMIT 1)
         UNION ALL
         (SELECT DISTINCT ON ((last_scan_at AT TIME ZONE 'UTC')::date) ${POINT_COLUMNS}
            FROM sca_scores
           WHERE agent_id = $1 AND policy_id = $2 AND last_scan_at >= $3 AND score IS NOT NULL
           ORDER BY (last_scan_at AT TIME ZONE 'UTC')::date, last_scan_at DESC)
       ) points
       ORDER BY last_scan_at`,
      [agentId, policyId, from],
    );
    return {
      points: rows.map((r) => ({
        scanAt: r.last_scan_at,
        score: r.score,
        passed: r.passed,
        failed: r.failed,
        notApplicable: r.not_applicable,
        total: r.total,
      })),
      checkedAt: rows.at(-1)?.checked_at ?? null,
    };
  }

  async deleteCheckedBefore(cutoff: Date, limit: number): Promise<number> {
    const [row] = await this._db.query<{ n: number }[]>(
      `WITH gone AS (
         DELETE FROM sca_scores
          WHERE ctid IN (SELECT ctid FROM sca_scores WHERE checked_at < $1 LIMIT $2)
         RETURNING 1)
       SELECT count(*)::int AS n FROM gone`,
      [cutoff, limit],
    );
    return row?.n ?? 0;
  }
}
