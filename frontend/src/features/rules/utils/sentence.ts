import {
  GROUP_LABELS,
  MITRE_FIELD,
  OPERATOR_LABELS,
  RULE_FIELDS,
} from '../constants/ruleFields.ts';
import type { IRuleCondition, IRuleDefinition, RuleSource } from '../types/rule.types.ts';

// Stands for a part that isn't filled in yet.
const BLANK = '…';

const NOUNS: Readonly<Record<RuleSource, { one: string; many: string }>> = {
  events: { one: 'event', many: 'events' },
  audit: { one: 'audit log entry', many: 'audit log entries' },
};

const orList = (items: readonly string[]): string =>
  items.length < 2 ? (items[0] ?? BLANK) : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`;

const count = (value: number | null): string =>
  value !== null && Number.isFinite(value) ? String(value) : BLANK;

// "the Wazuh rule is 5710 or 5712"
export const conditionText = (source: RuleSource, { field, op, value }: IRuleCondition): string => {
  const spec = RULE_FIELDS[source][field];
  if (!spec) return field || BLANK;
  const values = (Array.isArray(value) ? value : [value])
    .map(String)
    .filter((v) => v !== '' && v !== 'NaN')
    .map((v) => spec.options?.[v] ?? v);
  // The engine counts a missing value as not in the list.
  if (op === 'not_in') return `${spec.label} is not ${orList(values)}, or is missing`;
  return `${spec.label} ${op === 'in' ? 'is' : OPERATOR_LABELS[op]} ${orList(values)}`;
};

export const ruleSentence = (rule: IRuleDefinition): string => {
  const noun = NOUNS[rule.source];
  const group = GROUP_LABELS[rule.groupBy];
  const tests = rule.conditions.map((c) => `whose ${conditionText(rule.source, c)}`);
  const which = tests.length > 0 ? tests.join(' and ') : `whose ${BLANK}`;
  // Every event has an agent; the other fields can be empty.
  const ignored =
    rule.groupBy === 'agent_id'
      ? ''
      : ` ${noun.many.charAt(0).toUpperCase()}${noun.many.slice(1)} with no ${group} are ignored.`;
  if (rule.type === 'match') {
    return (
      `Raise a ${rule.severity} alert for every ${noun.one} ${which}, grouped by ${group}: ` +
      `repeats close together join one alert.${ignored}`
    );
  }
  const same =
    rule.groupBy === 'dst_user' ? `have the same ${group}` : `come from the same ${group}`;
  const minutes = rule.windowMinutes === 1 ? 'minute' : 'minutes';
  return (
    `Raise a ${rule.severity} alert when ${count(rule.thresholdCount)} ${noun.many} ${which} ` +
    `${same} within ${count(rule.windowMinutes)} ${minutes}.${ignored}`
  );
};

// For the list: "5 in 10 min, by source IP".
export const ruleShortForm = (rule: IRuleDefinition): string =>
  rule.type === 'match'
    ? `Every match, by ${GROUP_LABELS[rule.groupBy]}`
    : `${rule.thresholdCount} in ${rule.windowMinutes} min, by ${GROUP_LABELS[rule.groupBy]}`;

export const isMitreCondition = (field: string): boolean => field === MITRE_FIELD;
