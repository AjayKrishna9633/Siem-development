import type { Severity } from '@/lib/severity.ts';
import {
  GROUPS_BY_SOURCE,
  MITRE_FIELD,
  RULE_FIELDS,
  RULE_LIMITS,
  isList,
} from '../constants/ruleFields.ts';
import type {
  IRule,
  IRuleCondition,
  IRuleDefinition,
  RuleGroupBy,
  RuleOperator,
  RuleSource,
  RuleType,
} from '../types/rule.types.ts';
import { conditionText } from './sentence.ts';

export interface IConditionDraft {
  // React's key: rows can be removed from the middle.
  key: number;
  field: string;
  op: RuleOperator;
  value: string | string[];
  // For a list: typed, but not a chip yet. It counts as a value all the same.
  typed: string;
}

export interface IRuleDraft {
  name: string;
  description: string;
  type: RuleType;
  source: RuleSource;
  conditions: IConditionDraft[];
  groupBy: RuleGroupBy;
  thresholdCount: string;
  windowMinutes: string;
  severity: Severity;
  mitreIds: string[];
  typedMitreId: string;
  enabled: boolean;
}

export type RuleErrors = Readonly<Record<string, string>>;

// The values of a list with what is still in its input. A pasted "5710, 5712" can be two.
export const withTyped = (
  values: readonly string[],
  typed: string,
  splits: boolean | undefined,
): string[] => {
  const items = splits ? typed.split(/[\s,;]+/) : [typed.trim()];
  return [...new Set([...values, ...items.filter(Boolean)])];
};

let lastKey = 0;
const nextKey = () => ++lastKey;

const emptyValue = (op: RuleOperator): string | string[] => (isList(op) ? [] : '');

export const newCondition = (source: RuleSource): IConditionDraft => {
  const [field = ''] = Object.keys(RULE_FIELDS[source]);
  return withField({ key: nextKey(), field, op: 'equals', value: '', typed: '' }, source, field);
};

// Another field allows other operators and other values.
export const withField = (
  condition: IConditionDraft,
  source: RuleSource,
  field: string,
): IConditionDraft => {
  const op = RULE_FIELDS[source][field]?.operators[0] ?? 'equals';
  return { ...condition, field, op, value: emptyValue(op), typed: '' };
};

export const withOperator = (condition: IConditionDraft, op: RuleOperator): IConditionDraft => {
  const { value } = condition;
  if (isList(op) === Array.isArray(value)) return { ...condition, op };
  // Going from "is" to "is one of" keeps the value.
  if (Array.isArray(value))
    return { ...condition, op, value: value[0] ?? condition.typed, typed: '' };
  return { ...condition, op, value: value ? [value] : [] };
};

export const emptyDraft = (): IRuleDraft => ({
  name: '',
  description: '',
  type: 'threshold',
  source: 'events',
  conditions: [newCondition('events')],
  groupBy: 'src_ip',
  thresholdCount: '5',
  windowMinutes: '10',
  severity: 'medium',
  mitreIds: [],
  typedMitreId: '',
  enabled: false,
});

export const withSource = (draft: IRuleDraft, source: RuleSource): IRuleDraft => ({
  ...draft,
  source,
  conditions: [newCondition(source)],
  groupBy: GROUPS_BY_SOURCE[source][0] ?? draft.groupBy,
});

export const conditionDrafts = (conditions: readonly IRuleCondition[]): IConditionDraft[] =>
  conditions.map(({ field, op, value }) => ({
    key: nextKey(),
    field,
    op,
    value: Array.isArray(value) ? value : String(value),
    typed: '',
  }));

// The rule closest to a hunt: every match, as the hunt showed them. By agent, because every event has
// one: a rule leaves out events without a value to group by, such as those with no source IP.
export const draftFromHunt = (conditions: readonly IRuleCondition[]): IRuleDraft => {
  const draft = emptyDraft();
  const techniques = conditions.filter((c) => c.field === MITRE_FIELD).map((c) => String(c.value));
  return {
    ...draft,
    type: 'match',
    groupBy: 'agent_id',
    conditions: conditions.length > 0 ? conditionDrafts(conditions) : draft.conditions,
    mitreIds: [...new Set(techniques)],
  };
};

export const draftOf = (rule: IRule): IRuleDraft => ({
  name: rule.name,
  description: rule.description ?? '',
  type: rule.type,
  source: rule.source,
  conditions: conditionDrafts(rule.conditions),
  groupBy: rule.groupBy,
  thresholdCount: rule.thresholdCount === null ? '' : String(rule.thresholdCount),
  windowMinutes: rule.windowMinutes === null ? '' : String(rule.windowMinutes),
  severity: rule.severity,
  mitreIds: rule.mitreIds,
  typedMitreId: '',
  enabled: rule.enabled,
});

const numberOf = (text: string): number => (text.trim() === '' ? Number.NaN : Number(text));

export const toCondition = (
  source: RuleSource,
  { field, op, value, typed }: IConditionDraft,
): IRuleCondition => {
  const spec = RULE_FIELDS[source][field];
  if (Array.isArray(value)) return { field, op, value: withTyped(value, typed, spec?.splits) };
  return { field, op, value: spec?.numeric ? numberOf(value) : value.trim() };
};

export const definitionOf = (draft: IRuleDraft): IRuleDefinition => {
  const isThreshold = draft.type === 'threshold';
  return {
    name: draft.name.trim(),
    description: draft.description.trim() || null,
    type: draft.type,
    source: draft.source,
    conditions: draft.conditions.map((c) => toCondition(draft.source, c)),
    groupBy: draft.groupBy,
    thresholdCount: isThreshold ? numberOf(draft.thresholdCount) : null,
    windowMinutes: isThreshold ? numberOf(draft.windowMinutes) : null,
    severity: draft.severity,
    mitreIds: withTyped(draft.mitreIds, draft.typedMitreId, true),
  };
};

const contents = (draft: IRuleDraft): string =>
  JSON.stringify([definitionOf(draft), draft.enabled]);

export const isSameDraft = (a: IRuleDraft, b: IRuleDraft): boolean => contents(a) === contents(b);

const outside = (value: number | null, min: number, max: number): boolean =>
  value === null || !Number.isInteger(value) || value < min || value > max;

export const conditionErrors = (conditions: readonly IRuleCondition[]): RuleErrors => {
  const { LEVEL_MAX } = RULE_LIMITS;
  const errors: Record<string, string> = {};
  conditions.forEach(({ value }, i) => {
    const path = `conditions.${i}.value`;
    if (typeof value === 'number') {
      if (outside(value, 0, LEVEL_MAX)) errors[path] = `Use a whole number from 0 to ${LEVEL_MAX}`;
    } else if (value.length === 0) {
      errors[path] = Array.isArray(value) ? 'Enter at least one value' : 'Enter a value';
    }
  });
  return errors;
};

// Only what is missing or out of range. The server checks the rest, such as the form of an id.
export const draftErrors = (draft: IRuleDraft): RuleErrors => {
  const rule = definitionOf(draft);
  const { THRESHOLD_MIN, THRESHOLD_MAX, WINDOW_MIN, WINDOW_MAX } = RULE_LIMITS;
  const errors: Record<string, string> = { ...conditionErrors(rule.conditions) };
  if (!rule.name) errors['name'] = 'Enter a name';
  if (rule.mitreIds.length === 0) errors['mitreIds'] = 'Choose at least one MITRE technique';
  if (rule.type === 'threshold') {
    if (outside(rule.thresholdCount, THRESHOLD_MIN, THRESHOLD_MAX)) {
      errors['thresholdCount'] = `Use a whole number from ${THRESHOLD_MIN} to ${THRESHOLD_MAX}`;
    }
    if (outside(rule.windowMinutes, WINDOW_MIN, WINDOW_MAX)) {
      errors['windowMinutes'] = `Use ${WINDOW_MIN} to ${WINDOW_MAX} minutes`;
    }
  }
  return errors;
};

// Drops the errors of a field once it is edited, with those of the rows under it.
export const withoutErrors = (errors: RuleErrors, fields: readonly string[]): RuleErrors =>
  Object.fromEntries(
    Object.entries(errors).filter(([path]) => !fields.includes(path.split('.')[0] ?? path)),
  );

export interface IRuleDifference {
  label: string;
  from: string;
  to: string;
}

// What someone else changed between the version being edited and the newest one.
export const differences = (from: IRule, to: IRule): IRuleDifference[] => {
  const facts = (rule: IRule): [string, string][] => [
    ['Name', rule.name],
    ['Description', rule.description ?? 'none'],
    ['Conditions', rule.conditions.map((c) => conditionText(rule.source, c)).join('; ')],
    ['Matches', String(rule.thresholdCount ?? 'none')],
    ['Within', rule.windowMinutes === null ? 'none' : `${rule.windowMinutes} min`],
    ['Severity', rule.severity],
    ['MITRE techniques', rule.mitreIds.join(', ')],
    ['State', rule.enabled ? 'on' : 'off'],
  ];
  const after = facts(to);
  return facts(from).flatMap(([label, value], i) => {
    const newer = after[i]?.[1] ?? '';
    return value === newer ? [] : [{ label, from: value, to: newer }];
  });
};
