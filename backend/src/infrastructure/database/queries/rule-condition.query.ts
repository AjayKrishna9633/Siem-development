import { RuleOperator, RuleSource } from '../../../domain/enums/DetectionRule.ts';
import { conditionProblems } from '../../../domain/policies/rule-conditions.policy.ts';
import type { IRuleCondition } from '../../../domain/types/detection-rule.types.ts';

// The only column names a condition can put into SQL.
const COLUMNS: Readonly<Record<RuleSource, ReadonlyMap<string, string>>> = {
  [RuleSource.EVENTS]: new Map([
    ['rule_id', 'e.rule_id'],
    ['rule_level', 'e.rule_level'],
    ['rule_groups', 'e.rule_groups'],
    ['mitre_ids', 'e.mitre_ids'],
    ['agent_id', 'e.agent_id'],
    ['src_ip', 'e.src_ip'],
    ['src_user', 'e.src_user'],
    ['dst_user', 'e.dst_user'],
    ['location', 'e.location'],
  ]),
  [RuleSource.AUDIT]: new Map([
    ['action', 'e.action'],
    ['outcome', 'e.outcome'],
    ['ip_address', 'e.ip_address'],
    ['target_type', 'e.target_type'],
  ]),
};

// $n is the bound value's placeholder.
const TESTS: Readonly<Record<RuleOperator, (column: string, n: string) => string>> = {
  [RuleOperator.EQUALS]: (c, n) => `${c} = ${n}`,
  [RuleOperator.IN]: (c, n) => `${c} = ANY(${n}::text[])`,
  // An event without the field isn't in the list either.
  [RuleOperator.NOT_IN]: (c, n) => `(${c} IS NULL OR ${c} <> ALL(${n}::text[]))`,
  [RuleOperator.CONTAINS]: (c, n) => `${c} @> ARRAY[${n}]::text[]`,
  [RuleOperator.GTE]: (c, n) => `${c} >= ${n}`,
  [RuleOperator.LTE]: (c, n) => `${c} <= ${n}`,
  [RuleOperator.STARTS_WITH]: (c, n) => `starts_with(${c}, ${n})`,
};

// The rule's conditions over the table aliased e. Values are added to params and never put into
// the SQL. Checked again here, because conditions are JSON a later version may not know.
export const buildRuleWhere = (
  source: RuleSource,
  conditions: readonly IRuleCondition[],
  params: unknown[],
): string => {
  const [problem] = conditionProblems(source, conditions);
  if (problem)
    throw new Error(`Unusable condition (${problem.path.join('.')}): ${problem.message}`);
  return conditions
    .map(({ field, op, value }) => {
      const column = COLUMNS[source].get(field);
      if (!column) throw new Error('A condition names an unknown field');
      params.push(value);
      return TESTS[op](column, `$${params.length}`);
    })
    .join(' AND ');
};
