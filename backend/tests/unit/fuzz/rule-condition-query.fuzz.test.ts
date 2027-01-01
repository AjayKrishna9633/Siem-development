import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildRuleWhere } from '../../../src/infrastructure/database/queries/rule-condition.query.ts';
import { RULE_FIELDS } from '../../../src/domain/constants/detection-rules.ts';
import { RuleOperator, RuleSource } from '../../../src/domain/enums/DetectionRule.ts';
import type { IRuleCondition } from '../../../src/domain/types/detection-rule.types.ts';

const hostileArb = fc.oneof(
  fc.constantFrom(
    "' OR 1=1 --",
    "root'; DROP TABLE users; --",
    '$1',
    '/* x */',
    'a") OR ("1"="1',
    '\\',
  ),
  fc.string({ minLength: 1, maxLength: 20 }),
);
const valueArb = fc.oneof(
  hostileArb,
  fc.array(hostileArb, { minLength: 1, maxLength: 3 }),
  fc.integer({ min: -1, max: 20 }),
);

// A field the source has, an operator it allows and a value of the right shape, mostly hostile.
const fittingArb = (source: RuleSource): fc.Arbitrary<IRuleCondition> =>
  fc.constantFrom(...RULE_FIELDS[source].entries()).chain(([field, spec]) =>
    fc.constantFrom(...spec.operators).chain((op) => {
      const shaped =
        spec.kind === 'level'
          ? fc.integer({ min: 0, max: 16 })
          : op === RuleOperator.IN || op === RuleOperator.NOT_IN
            ? fc.array(hostileArb, { minLength: 1, maxLength: 3 })
            : hostileArb;
      return fc.record({
        field: fc.constant(field),
        op: fc.constant(op),
        value: fc.oneof({ weight: 4, arbitrary: shaped }, valueArb),
      });
    }),
  );

const anyArb: fc.Arbitrary<IRuleCondition> = fc.record({
  field: fc.constantFrom('e.password', 'rule_id', 'action', ''),
  op: fc.constantFrom(...Object.values(RuleOperator)),
  value: valueArb,
});

const caseArb = fc.constantFrom(RuleSource.EVENTS, RuleSource.AUDIT).chain((source) =>
  fc.record({
    source: fc.constant(source),
    conditions: fc.array(fc.oneof({ weight: 9, arbitrary: fittingArb(source) }, anyArb), {
      minLength: 1,
      maxLength: 3,
    }),
  }),
);

// Columns, keywords, operators and placeholders: nothing a value could add.
const SQL_SKELETON = /^[A-Za-z_.$\d ()=<>@:,[\]]*$/;

describe('buildRuleWhere properties', () => {
  it('binds every accepted value as a parameter and never writes one into the SQL', async () => {
    let accepted = 0;
    await fc.assert(
      fc.property(caseArb, ({ source, conditions }) => {
        const params: unknown[] = ['earlier'];
        let sql: string;
        try {
          sql = buildRuleWhere(source, conditions, params);
        } catch {
          expect(params).toEqual(['earlier']);
          return;
        }
        accepted++;
        expect(params.slice(1)).toEqual(conditions.map((c) => c.value));
        expect(sql).toMatch(SQL_SKELETON);
        const placeholders = [...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
        expect(new Set(placeholders)).toEqual(new Set(conditions.map((_, i) => i + 2)));
      }),
      { numRuns: 2_000 },
    );
    // Without enough accepted cases the property says little.
    expect(accepted).toBeGreaterThan(200);
  });
});
