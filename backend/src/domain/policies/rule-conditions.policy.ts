import { AlertSeverity } from '../enums/AlertSeverity.ts';
import { RuleOperator, RuleSource, RuleType } from '../enums/DetectionRule.ts';
import { MITRE_TECHNIQUE_ID } from '../constants/events.ts';
import { RULE_FIELDS, RULE_GROUP_BY, RULE_LIMITS } from '../constants/detection-rules.ts';
import type {
  IRuleCondition,
  IRuleDefinition,
  IRuleField,
  IRuleProblem,
} from '../types/detection-rule.types.ts';

const isWithin = (value: unknown, min: number, max: number): boolean =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

// Postgres can't store it in text.
const hasNull = (text: string): boolean => text.includes('\0');

const textProblem = (field: IRuleField, value: unknown): string | null => {
  if (typeof value !== 'string' || value.trim() === '') return 'Enter a value';
  if (hasNull(value)) return 'The value has a character that is not allowed';
  if (value.length > RULE_LIMITS.VALUE_LENGTH) {
    return `Use at most ${RULE_LIMITS.VALUE_LENGTH} characters`;
  }
  if (field.pattern && !field.pattern.test(value)) return 'This value has the wrong form';
  if (field.values && !field.values.includes(value)) return 'Choose one of the known values';
  return null;
};

const valueProblem = (field: IRuleField, { op, value }: IRuleCondition): string | null => {
  if (field.kind === 'level') {
    return isWithin(value, 0, RULE_LIMITS.LEVEL_MAX)
      ? null
      : `Use a whole number from 0 to ${RULE_LIMITS.LEVEL_MAX}`;
  }
  if (op !== RuleOperator.IN && op !== RuleOperator.NOT_IN) return textProblem(field, value);
  if (!Array.isArray(value) || value.length === 0) return 'Enter at least one value';
  if (value.length > RULE_LIMITS.VALUES) return `Use at most ${RULE_LIMITS.VALUES} values`;
  return value.map((item) => textProblem(field, item)).find((p) => p !== null) ?? null;
};

export const conditionProblems = (
  source: RuleSource,
  conditions: readonly IRuleCondition[],
): IRuleProblem[] => {
  if (conditions.length < 1 || conditions.length > RULE_LIMITS.CONDITIONS) {
    return [{ path: ['conditions'], message: `Use 1 to ${RULE_LIMITS.CONDITIONS} conditions` }];
  }
  return conditions.flatMap((condition, i): IRuleProblem[] => {
    const field = RULE_FIELDS[source].get(condition.field);
    if (!field) {
      return [{ path: ['conditions', i, 'field'], message: 'This field is not available' }];
    }
    if (!field.operators.includes(condition.op)) {
      return [{ path: ['conditions', i, 'op'], message: 'This field does not support that test' }];
    }
    const message = valueProblem(field, condition);
    return message ? [{ path: ['conditions', i, 'value'], message }] : [];
  });
};

const thresholdProblems = (rule: IRuleDefinition): IRuleProblem[] => {
  const { THRESHOLD_MIN, THRESHOLD_MAX, WINDOW_MIN, WINDOW_MAX } = RULE_LIMITS;
  if (rule.type === RuleType.MATCH) {
    return rule.thresholdCount === null && rule.windowMinutes === null
      ? []
      : [{ path: ['thresholdCount'], message: 'Only threshold rules have a count and a window' }];
  }
  const problems: IRuleProblem[] = [];
  if (!isWithin(rule.thresholdCount, THRESHOLD_MIN, THRESHOLD_MAX)) {
    problems.push({
      path: ['thresholdCount'],
      message: `Use a whole number from ${THRESHOLD_MIN} to ${THRESHOLD_MAX}`,
    });
  }
  if (!isWithin(rule.windowMinutes, WINDOW_MIN, WINDOW_MAX)) {
    problems.push({
      path: ['windowMinutes'],
      message: `Use ${WINDOW_MIN} to ${WINDOW_MAX} minutes`,
    });
  }
  return problems;
};

// Everything wrong with a rule as written. The request schema shows these to the person; the use
// cases run them again, so no other caller can save a rule the schema would refuse.
export const ruleProblems = (rule: IRuleDefinition): IRuleProblem[] => {
  const problems: IRuleProblem[] = [];
  const name = rule.name.trim();
  if (name === '' || name.length > RULE_LIMITS.NAME) {
    problems.push({ path: ['name'], message: `Use 1 to ${RULE_LIMITS.NAME} characters` });
  }
  if ((rule.description?.length ?? 0) > RULE_LIMITS.DESCRIPTION) {
    problems.push({
      path: ['description'],
      message: `Use at most ${RULE_LIMITS.DESCRIPTION} characters`,
    });
  }
  if (hasNull(name) || hasNull(rule.description ?? '')) {
    problems.push({ path: ['name'], message: 'The text has a character that is not allowed' });
  }
  if (!Object.values(RuleType).includes(rule.type)) {
    problems.push({ path: ['type'], message: 'Choose match or threshold' });
  }
  if (!Object.values(AlertSeverity).includes(rule.severity)) {
    problems.push({ path: ['severity'], message: 'Choose a severity' });
  }
  if (rule.mitreIds.length < 1 || rule.mitreIds.length > RULE_LIMITS.MITRE_IDS) {
    problems.push({
      path: ['mitreIds'],
      message: `Choose 1 to ${RULE_LIMITS.MITRE_IDS} MITRE techniques`,
    });
  } else if (!rule.mitreIds.every((id) => MITRE_TECHNIQUE_ID.test(id))) {
    problems.push({
      path: ['mitreIds'],
      message: 'Use MITRE technique ids, e.g. T1110 or T1110.001',
    });
  }
  problems.push(...thresholdProblems(rule));
  if (!Object.values(RuleSource).includes(rule.source)) {
    return [...problems, { path: ['source'], message: 'Choose events or audit' }];
  }
  if (!RULE_GROUP_BY[rule.source].includes(rule.groupBy)) {
    problems.push({ path: ['groupBy'], message: 'This source cannot be grouped by that field' });
  }
  return [...problems, ...conditionProblems(rule.source, rule.conditions)];
};
