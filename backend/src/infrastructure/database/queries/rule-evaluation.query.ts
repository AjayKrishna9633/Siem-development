import { RULE_ENGINE } from '../../../domain/constants/detection-rules.ts';
import { RuleGroupBy, RuleSource } from '../../../domain/enums/DetectionRule.ts';
import { microsText } from '../../../domain/policies/micro-time.policy.ts';
import type { IHitSpan } from '../../../domain/types/detection-rule.types.ts';
import type {
  IStoredRule,
  RuleRange,
} from '../../../application/types/use-case/detection-rule.types.ts';
import { buildRuleWhere } from './rule-condition.query.ts';

export interface IRuleQuery {
  sql: string;
  params: unknown[];
}

export const utcText = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

// What an event is grouped on; null or empty leaves it out. A loopback address means a different
// machine on every agent, so there the agent is part of the key.
const GROUP_KEY: Readonly<Record<RuleGroupBy, string>> = {
  [RuleGroupBy.SRC_IP]: `CASE WHEN e.src_ip = '::1' OR starts_with(e.src_ip, '127.')
      THEN e.src_ip || ' (agent ' || e.agent_id || ')' ELSE NULLIF(e.src_ip, '') END`,
  [RuleGroupBy.SRC_USER]: `NULLIF(e.src_user, '')`,
  [RuleGroupBy.DST_USER]: `NULLIF(e.dst_user, '')`,
  [RuleGroupBy.AGENT_ID]: 'e.agent_id',
  [RuleGroupBy.IP_ADDRESS]: `NULLIF(e.ip_address, '')`,
};

const TABLES: Readonly<Record<RuleSource, { from: string; time: string; agent: string }>> = {
  [RuleSource.EVENTS]: {
    from: 'security_events e',
    time: 'e.event_time',
    agent: 'e.agent_id, e.agent_name, e.location',
  },
  [RuleSource.AUDIT]: {
    from: 'audit_logs e',
    time: 'e.occurred_at',
    agent: `NULL AS agent_id, NULL AS agent_name, '' AS location`,
  },
};

export const RULE_TIME: Readonly<Record<RuleSource, string>> = {
  [RuleSource.EVENTS]: TABLES[RuleSource.EVENTS].time,
  [RuleSource.AUDIT]: TABLES[RuleSource.AUDIT].time,
};

const columns = (rule: IStoredRule): string => {
  const { time, agent } = TABLES[rule.source];
  return `e.id::text AS id, ${utcText(time)} AS at, ${GROUP_KEY[rule.groupBy]} AS key, ${agent}`;
};

const binder = (params: unknown[]) => (value: unknown) => {
  params.push(value);
  return `$${params.length}`;
};

const upToSql = (range: RuleRange, bind: (value: unknown) => string): string =>
  range.source === RuleSource.EVENTS
    ? `e.id <= ${bind(range.upTo)}::bigint`
    : `(e.occurred_at, e.id) <= (${bind(range.upTo.at)}::timestamptz, ${bind(range.upTo.id)}::uuid)`;

const afterSql = (range: RuleRange, bind: (value: unknown) => string): string =>
  range.source === RuleSource.EVENTS
    ? `e.id > ${bind(range.after)}::bigint`
    : `(e.occurred_at, e.id) > (${bind(range.after.at)}::timestamptz, ${bind(range.after.id)}::uuid)`;

export const ruleHitsQuery = (rule: IStoredRule, range: RuleRange): IRuleQuery => {
  const params: unknown[] = [];
  const bind = binder(params);
  const sql = `
  SELECT ${columns(rule)}
    FROM ${TABLES[rule.source].from}
   WHERE ${afterSql(range, bind)} AND ${upToSql(range, bind)}
     AND ${buildRuleWhere(rule.source, rule.conditions, params)}
     AND ${GROUP_KEY[rule.groupBy]} IS NOT NULL`;
  return { sql, params };
};

export const ruleLookBackQuery = (
  rule: IStoredRule,
  range: RuleRange,
  keys: readonly string[],
  span: IHitSpan,
): IRuleQuery => {
  const params: unknown[] = [];
  const bind = binder(params);
  const { from, time } = TABLES[rule.source];
  const sql = `
  SELECT id, at, key, agent_id, agent_name, location
    FROM (SELECT ${columns(rule)},
                 row_number() OVER (PARTITION BY ${GROUP_KEY[rule.groupBy]}
                                    ORDER BY ${time} DESC, e.id DESC) AS n
            FROM ${from}
           WHERE ${time} >= ${bind(microsText(span.first))}::timestamptz
             AND ${time} <= ${bind(microsText(span.last))}::timestamptz
             AND ${upToSql(range, bind)}
             AND ${buildRuleWhere(rule.source, rule.conditions, params)}
             AND ${GROUP_KEY[rule.groupBy]} = ANY(${bind(keys)}::text[])) hits
   WHERE n <= ${bind(RULE_ENGINE.LOOKBACK_PER_KEY)}`;
  return { sql, params };
};

// Where the next batch of audit rows ends. $1 time and $2 id of the cursor, $3 rows, $4 seconds.
export const AUDIT_RANGE_SQL = `
  SELECT ${utcText('occurred_at')} AS at, id, n
    FROM (SELECT occurred_at, id, row_number() OVER (ORDER BY occurred_at, id)::int AS n
            FROM audit_logs
           WHERE (occurred_at, id) > ($1::timestamptz, $2::uuid)
             AND occurred_at <= now() - make_interval(secs => $4)
           ORDER BY occurred_at, id
           LIMIT $3) next_rows
   ORDER BY n DESC
   LIMIT 1`;

// IDX_alerts_rule_group. $1 rule, $2 keys, $3 and $4 the span. Locked, so nobody closes one while
// it is being extended.
export const RULE_OPEN_ALERTS_SQL = `
  SELECT id, group_key AS key, agent_id, ${utcText('first_seen')} AS first_seen,
         ${utcText('last_seen')} AS last_seen
    FROM alerts
   WHERE source = 'rule' AND rule_ref = $1 AND group_key = ANY($2::text[])
     AND status IN ('new', 'acknowledged', 'investigating')
     AND last_seen >= $3::timestamptz AND first_seen <= $4::timestamptz
   ORDER BY alerts.last_seen DESC, id
     FOR UPDATE`;

// IDX_alerts_rule_group, one probe per key. $1 rule, $2 keys.
export const RULE_LAST_CLOSED_SQL = `
  SELECT k.key, ${utcText('c.last_seen')} AS last_seen
    FROM unnest($2::text[]) AS k(key)
   CROSS JOIN LATERAL (
     SELECT last_seen FROM alerts
      WHERE source = 'rule' AND rule_ref = $1 AND group_key = k.key
        AND status IN ('resolved', 'false_positive')
      ORDER BY last_seen DESC
      LIMIT 1) c`;
