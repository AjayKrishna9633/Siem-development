import { z } from 'zod';
import { RULE_LIMITS } from '../../domain/constants/detection-rules.ts';
import { AlertSeverity } from '../../domain/enums/AlertSeverity.ts';
import {
  RuleGroupBy,
  RuleOperator,
  RuleSource,
  RuleType,
} from '../../domain/enums/DetectionRule.ts';
import { ruleProblems } from '../../domain/policies/rule-conditions.policy.ts';
import type { IRuleDefinition } from '../../domain/types/detection-rule.types.ts';

const versionField = z.number('version is required').int().min(0);

// Shapes only. What a value may be depends on its field, which ruleProblems() knows.
export const conditionSchema = z.strictObject({
  field: z.string(),
  op: z.enum(RuleOperator),
  value: z.union([z.string(), z.number(), z.array(z.string()).max(RULE_LIMITS.VALUES)]),
});

const definition = {
  name: z.string().trim(),
  description: z
    .string()
    .trim()
    .nullish()
    .transform((text) => text || null),
  type: z.enum(RuleType),
  source: z.enum(RuleSource),
  conditions: z.array(conditionSchema),
  groupBy: z.enum(RuleGroupBy),
  thresholdCount: z.number().nullish().default(null),
  windowMinutes: z.number().nullish().default(null),
  severity: z.enum(AlertSeverity),
  mitreIds: z.array(z.string().trim()).transform((ids) => [...new Set(ids)]),
};

const checkRule = (rule: IRuleDefinition, ctx: z.RefinementCtx): void => {
  for (const { path, message } of ruleProblems(rule)) {
    ctx.addIssue({ code: 'custom', message, path });
  }
};

export const createRuleSchema = z
  .strictObject({ ...definition, enabled: z.boolean().default(false) })
  .superRefine(checkRule)
  .transform(({ enabled, ...rule }) => ({ definition: rule, enabled }));

export const previewRuleSchema = z
  .strictObject(definition)
  .superRefine(checkRule)
  .transform((rule) => ({ definition: rule }));

export const updateRuleSchema = z
  .strictObject({ ...definition, version: versionField })
  .superRefine(checkRule)
  .transform(({ version, ...rule }) => ({ definition: rule, version }));

export const ruleVersionSchema = z.strictObject({ version: versionField });

export const listRulesQuerySchema = z.object({
  archived: z
    .enum(['true', 'false'], 'Use true or false')
    .default('false')
    .transform((value) => value === 'true'),
});
