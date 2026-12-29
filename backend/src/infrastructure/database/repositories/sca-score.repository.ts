import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type { IScaScoreRepository } from '../../../application/interfaces/repositories/sca-score.repository.interface.ts';
import type { ICurrentScaScore, IScaScore } from '../../../domain/types/agent-sca.types.ts';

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
}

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

  async findCurrent(since: Date): Promise<ICurrentScaScore[]> {
    const rows = await this._db.query<ICurrentScaScoreRow[]>(
      `SELECT agent_id, policy_id, policy_name, passed, failed, not_applicable, total, score,
              last_scan_at, checked_at
         FROM (SELECT *, max(checked_at) OVER (PARTITION BY agent_id) AS newest
                 FROM sca_scores WHERE checked_at >= $1) s
        WHERE checked_at = newest
        ORDER BY agent_id, policy_id`,
      [since],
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
    }));
  }
}
