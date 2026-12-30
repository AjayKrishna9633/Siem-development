import { injectable, inject } from 'inversify';
import type { DataSource, EntityManager } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { RuleSource } from '../../../domain/enums/DetectionRule.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { microsOf } from '../../../domain/policies/micro-time.policy.ts';
import type { IRulePreviewRepository } from '../../../application/interfaces/repositories/rule-preview.repository.interface.ts';
import type {
  IRulePreviewLimits,
  IRulePreviewMatches,
  IStoredRule,
  RuleRange,
} from '../../../application/types/use-case/detection-rule.types.ts';
import { toRuleHit } from '../mappers/detection-rule.mapper.ts';
import {
  PREVIEW_AUDIT_PERIOD_SQL,
  PREVIEW_EVENT_PERIOD_SQL,
  previewHitsQuery,
} from '../queries/rule-preview.query.ts';
import type { IPreviewPeriodRow, IRuleHitRow } from '../rows/detection-rule.row.ts';

const PG_QUERY_CANCELED = '57014';
const LOWEST_UUID = '00000000-0000-0000-0000-000000000000';
const HIGHEST_UUID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

const isTimeout = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && 'code' in err && err.code === PG_QUERY_CANCELED;

const rangeOf = (source: RuleSource, row: IPreviewPeriodRow): RuleRange =>
  source === RuleSource.EVENTS
    ? // No ids: nothing is stored for these days, and this range is empty too.
      { source, after: row.after ?? '0', upTo: row.up_to ?? '0' }
    : {
        source,
        after: { at: row.since, id: LOWEST_UUID },
        upTo: { at: row.until, id: HIGHEST_UUID },
      };

@injectable()
export class PostgresRulePreviewRepository implements IRulePreviewRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async recentMatches(rule: IStoredRule, limits: IRulePreviewLimits): Promise<IRulePreviewMatches> {
    try {
      // One view of the data for both queries.
      return await this._db.transaction('REPEATABLE READ', async (tx) => {
        await tx.query('SET TRANSACTION READ ONLY');
        await tx.query(`SET LOCAL statement_timeout = ${limits.STATEMENT_TIMEOUT_MS}`);
        return this.read(tx, rule, limits);
      });
    } catch (err) {
      if (isTimeout(err)) {
        throw new AppError(AppErrorCode.RULE_PREVIEW_TIMEOUT, ErrorMessage.RULE_PREVIEW_TIMEOUT);
      }
      throw err;
    }
  }

  private async read(
    tx: EntityManager,
    rule: IStoredRule,
    { DAYS, MAX_MATCHES }: IRulePreviewLimits,
  ): Promise<IRulePreviewMatches> {
    const [period] = await tx.query<IPreviewPeriodRow[]>(
      rule.source === RuleSource.EVENTS ? PREVIEW_EVENT_PERIOD_SQL : PREVIEW_AUDIT_PERIOD_SQL,
      [DAYS],
    );
    if (!period) throw new Error('Reading the period returned nothing');
    const range = rangeOf(rule.source, period);
    // One more than the cap, to know whether there were more.
    const { sql, params } = previewHitsQuery(rule, range, period, MAX_MATCHES + 1);
    const rows = await tx.query<IRuleHitRow[]>(sql, params);
    const hits = rows.slice(0, MAX_MATCHES).map(toRuleHit);
    const partial = rows.length > MAX_MATCHES;
    const oldest = hits.at(-1);
    return {
      hits,
      range,
      from: partial && oldest ? oldest.at : microsOf(period.covered_from),
      to: microsOf(period.until),
      partial,
    };
  }
}
