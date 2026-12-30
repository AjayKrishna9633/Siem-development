import type {
  IStoredRule,
  RuleRange,
} from '../../../application/types/use-case/detection-rule.types.ts';
import { RULE_TIME, ruleHitsQuery, utcText, type IRuleQuery } from './rule-evaluation.query.ts';

// $1 is the number of days. covered_from is later than since when less than that is stored.
const periodSql = (table: string, time: string, ids: string) => `
  SELECT ${utcText('since')} AS since, ${utcText('now()')} AS until,
         ${utcText(`GREATEST(since, (SELECT min(${time}) FROM ${table}))`)} AS covered_from,
         ${ids}
    FROM (SELECT now() - make_interval(hours => $1 * 24) AS since) period`;

// The ids of those days. Apart, each is one step into the primary key of a few partitions;
// together, Postgres reads every row. Without the time, it would look in all partitions.
export const PREVIEW_EVENT_PERIOD_SQL = periodSql(
  'security_events',
  'event_time',
  `(SELECT min(id) - 1 FROM security_events
     WHERE event_time >= now() - make_interval(hours => $1 * 24))::text AS after,
   (SELECT max(id) FROM security_events
     WHERE event_time >= now() - make_interval(hours => $1 * 24))::text AS up_to`,
);

export const PREVIEW_AUDIT_PERIOD_SQL = periodSql(
  'audit_logs',
  'occurred_at',
  'NULL AS after, NULL AS up_to',
);

// The live query for the range, newest first and capped. Its ids alone wouldn't tell Postgres
// which daily partitions to skip, nor leave out an old event that was stored late.
export const previewHitsQuery = (
  rule: IStoredRule,
  range: RuleRange,
  period: { since: string; until: string },
  limit: number,
): IRuleQuery => {
  const { sql, params } = ruleHitsQuery(rule, range);
  const time = RULE_TIME[rule.source];
  const n = params.length;
  return {
    sql: `${sql}
     AND ${time} >= $${n + 1}::timestamptz AND ${time} <= $${n + 2}::timestamptz
   ORDER BY ${time} DESC, e.id DESC
   LIMIT $${n + 3}`,
    params: [...params, period.since, period.until, limit],
  };
};
