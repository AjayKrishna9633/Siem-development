import { describe, expect, it } from 'vitest';
import { RULE_FIELDS } from '../../src/domain/constants/detection-rules.ts';
import { AlertSeverity } from '../../src/domain/enums/AlertSeverity.ts';
import {
  RuleGroupBy,
  RuleOperator,
  RuleSource,
  RuleType,
} from '../../src/domain/enums/DetectionRule.ts';
import {
  conditionProblems,
  ruleProblems,
} from '../../src/domain/policies/rule-conditions.policy.ts';
import type {
  IRuleCondition,
  IRuleDefinition,
} from '../../src/domain/types/detection-rule.types.ts';
import { buildRuleWhere } from '../../src/infrastructure/database/queries/rule-condition.query.ts';

const cond = (field: string, op: string, value: unknown) =>
  ({ field, op, value }) as unknown as IRuleCondition;

const build = (source: RuleSource, ...conditions: IRuleCondition[]) => {
  const params: unknown[] = ['earlier'];
  return { sql: buildRuleWhere(source, conditions, params), params: params.slice(1) };
};

const EVIL = `x'); DROP TABLE alerts; --`;

describe('rule conditions as SQL', () => {
  it.each([
    ['rule_id', 'equals', '5710', 'e.rule_id = $2'],
    ['rule_id', 'in', ['5710', '5712'], 'e.rule_id = ANY($2::text[])'],
    ['src_user', 'not_in', ['a'], '(e.src_user IS NULL OR e.src_user <> ALL($2::text[]))'],
    ['rule_groups', 'contains', 'sshd', 'e.rule_groups @> ARRAY[$2]::text[]'],
    ['mitre_ids', 'contains', 'T1110.001', 'e.mitre_ids @> ARRAY[$2]::text[]'],
    ['rule_level', 'equals', 5, 'e.rule_level = $2'],
    ['rule_level', 'gte', 10, 'e.rule_level >= $2'],
    ['rule_level', 'lte', 0, 'e.rule_level <= $2'],
    ['location', 'starts_with', '/var/', 'starts_with(e.location, $2)'],
  ])('%s %s %j', (field, op, value, sql) => {
    expect(build(RuleSource.EVENTS, cond(field, op, value))).toEqual({ sql, params: [value] });
  });

  it('joins conditions with AND, binding each value in turn', () => {
    expect(
      build(
        RuleSource.AUDIT,
        cond('action', 'equals', 'auth.login.failure'),
        cond('ip_address', 'not_in', ['10.0.0.1']),
      ),
    ).toEqual({
      sql: 'e.action = $2 AND (e.ip_address IS NULL OR e.ip_address <> ALL($3::text[]))',
      params: ['auth.login.failure', ['10.0.0.1']],
    });
  });

  it('has a column for every field on the whitelist', () => {
    const sample = { text: 'x', list: 'x', level: 1 };
    for (const source of Object.values(RuleSource)) {
      for (const [name, field] of RULE_FIELDS[source]) {
        for (const op of field.operators) {
          const example =
            field.values?.[0] ??
            { rule_id: '1', agent_id: '001', mitre_ids: 'T1110' }[name] ??
            sample[field.kind];
          const isList = op === RuleOperator.IN || op === RuleOperator.NOT_IN;
          expect(build(source, cond(name, op, isList ? [example] : example)).sql).toContain(
            `e.${name}`,
          );
        }
      }
    }
  });

  it('binds a hostile value and never writes it into the SQL', () => {
    for (const [field, op, value] of [
      ['src_user', 'equals', EVIL],
      ['src_ip', 'in', [EVIL]],
      ['dst_user', 'not_in', [EVIL]],
      ['location', 'starts_with', EVIL],
    ] as const) {
      const { sql, params } = build(RuleSource.EVENTS, cond(field, op, value));
      expect(sql).not.toContain('DROP');
      expect(params).toEqual([value]);
    }
  });

  it.each([
    ['a field', cond(EVIL, 'equals', 'x')],
    ['an inherited name', cond('constructor', 'equals', 'x')],
    ['a field of the other source', cond('action', 'equals', 'auth.login.failure')],
    ['an operator', cond('src_ip', `= '' OR 1=1 --`, 'x')],
    ['an inherited operator', cond('src_ip', 'toString', 'x')],
    ['an operator of another field', cond('src_ip', 'gte', 'x')],
    ['a pattern', cond('rule_id', 'equals', EVIL)],
    ['an object value', cond('src_ip', 'equals', { a: 1 })],
    ['a list for one value', cond('src_ip', 'equals', ['x'])],
    ['one value for a list', cond('src_ip', 'in', 'x')],
    ['an empty list', cond('src_ip', 'in', [])],
    ['a long list', cond('src_ip', 'in', Array(51).fill('x'))],
    ['a text level', cond('rule_level', 'gte', '5')],
    ['a level out of range', cond('rule_level', 'gte', 17)],
    ['a null byte', cond('src_user', 'equals', 'a\0b')],
    ['a blank', cond('src_user', 'equals', '  ')],
  ])('refuses %s', (_name, condition) => {
    expect(conditionProblems(RuleSource.EVENTS, [condition])).toHaveLength(1);
    expect(() => build(RuleSource.EVENTS, condition)).toThrow(/Unusable condition/);
  });
});

describe('a rule as written', () => {
  const rule: IRuleDefinition = {
    name: 'SSH guessing',
    description: null,
    type: RuleType.THRESHOLD,
    source: RuleSource.EVENTS,
    conditions: [cond('rule_id', 'equals', '5710')],
    groupBy: RuleGroupBy.SRC_IP,
    thresholdCount: 5,
    windowMinutes: 10,
    severity: AlertSeverity.HIGH,
    mitreIds: ['T1110'],
  };
  const paths = (over: Record<string, unknown>) =>
    ruleProblems({ ...rule, ...over } as IRuleDefinition).map((p) => p.path.join('.'));

  it('accepts a good threshold rule and a good match rule', () => {
    expect(paths({})).toEqual([]);
    expect(paths({ type: 'match', thresholdCount: null, windowMinutes: null })).toEqual([]);
  });

  it.each([
    [{ name: ' ' }, 'name'],
    [{ name: 'x'.repeat(121) }, 'name'],
    [{ description: 'x'.repeat(501) }, 'description'],
    [{ description: 'a\0b' }, 'name'],
    [{ type: 'sequence', thresholdCount: 5 }, 'type'],
    [{ source: 'syslog' }, 'source'],
    [{ severity: 'urgent' }, 'severity'],
    [{ groupBy: 'ip_address' }, 'groupBy'],
    [{ thresholdCount: 1 }, 'thresholdCount'],
    [{ thresholdCount: 1001 }, 'thresholdCount'],
    [{ thresholdCount: null }, 'thresholdCount'],
    [{ windowMinutes: 1.5 }, 'windowMinutes'],
    [{ windowMinutes: 1441 }, 'windowMinutes'],
    [{ type: 'match' }, 'thresholdCount'],
    [{ mitreIds: [] }, 'mitreIds'],
    [{ mitreIds: ['brute force'] }, 'mitreIds'],
    [{ conditions: [] }, 'conditions'],
    [{ conditions: Array(6).fill(rule.conditions[0]) }, 'conditions'],
  ])('refuses %j', (over, path) => {
    expect(paths(over)).toEqual([path]);
  });
});
