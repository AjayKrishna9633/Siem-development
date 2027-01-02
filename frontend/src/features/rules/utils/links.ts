import { RULE_FIELDS, RULE_LIMITS, isList } from '../constants/ruleFields.ts';
import type { IRuleCondition, RuleOperator, RuleSource } from '../types/rule.types.ts';
import { conditionErrors } from './form.ts';

export const NEW_RULE = 'new';
// As long as the text of a hunt can be.
const MAX_TEXT_LENGTH = 100;

// Every alert the rule raised, closed ones too. The Alerts page shows 30 days unless told otherwise;
// 90 is the most it can show.
export const ruleAlertsPath = (ruleId: string): string =>
  `/alerts?${new URLSearchParams({ rule: ruleId, status: 'all', range: '90d' })}`;

const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

// Null when the condition isn't one the form could have made. The server checks the values.
const readCondition = (source: RuleSource, raw: unknown): IRuleCondition | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const { field, op, value } = raw as Record<string, unknown>;
  if (typeof field !== 'string' || !Object.hasOwn(RULE_FIELDS[source], field)) return null;
  const spec = RULE_FIELDS[source][field];
  if (!spec?.operators.includes(op as RuleOperator)) return null;
  const operator = op as RuleOperator;
  const fits = isList(operator)
    ? isTextList(value)
    : typeof value === (spec.numeric ? 'number' : 'string');
  if (!fits) return null;
  const condition = { field, op: operator, value: value as IRuleCondition['value'] };
  return Object.keys(conditionErrors([condition])).length === 0 ? condition : null;
};

// Not ok when something was left out, so fewer conditions came back than were meant.
export const readConditions = (
  source: RuleSource,
  raw: string | null,
): { conditions: IRuleCondition[]; ok: boolean } => {
  if (raw === null) return { conditions: [], ok: true };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { conditions: [], ok: false };
  }
  if (!Array.isArray(parsed)) return { conditions: [], ok: false };
  const conditions = parsed
    .map((item) => readCondition(source, item))
    .filter((c) => c !== null)
    .slice(0, RULE_LIMITS.CONDITIONS);
  return { conditions, ok: conditions.length === parsed.length };
};

// What a new rule starts from when it is made from a hunt.
export interface IRuleStart {
  conditions: IRuleCondition[];
  // What the hunt also searched for. A rule can't.
  text: string | null;
  // Something in the link wasn't valid and was left out.
  incomplete: boolean;
}

// The new rule form, filled in from a hunt.
export const newRulePath = (conditions: readonly IRuleCondition[], text?: string): string =>
  `/rules?${new URLSearchParams({
    rule: NEW_RULE,
    conditions: JSON.stringify(conditions.map(({ field, op, value }) => ({ field, op, value }))),
    ...(text && { text }),
  })}`;

export const ruleStartFrom = (params: URLSearchParams): IRuleStart | null => {
  const raw = params.get('conditions');
  if (raw === null) return null;
  const { conditions, ok } = readConditions('events', raw);
  const text = params.get('text')?.trim().slice(0, MAX_TEXT_LENGTH);
  return { conditions, text: text || null, incomplete: !ok };
};
