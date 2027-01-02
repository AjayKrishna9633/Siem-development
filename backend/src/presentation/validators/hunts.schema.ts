import { z } from 'zod';
import { RuleSource } from '../../domain/enums/DetectionRule.ts';
import { HuntRange } from '../../domain/enums/HuntRange.ts';
import { conditionProblems } from '../../domain/policies/rule-conditions.policy.ts';
import { savedHuntProblems } from '../../domain/policies/saved-hunt.policy.ts';
import { conditionSchema } from './detection-rules.schema.ts';
import { eventPageFields } from './events.schema.ts';

export const searchHuntSchema = z
  .strictObject({ ...eventPageFields, conditions: z.array(conditionSchema) })
  .superRefine(({ conditions, q }, ctx) => {
    for (const { path, message } of conditionProblems(RuleSource.EVENTS, conditions)) {
      ctx.addIssue({ code: 'custom', message, path });
    }
    // Postgres can't take it in text.
    if (q?.includes('\0')) {
      ctx.addIssue({
        code: 'custom',
        message: 'The text has a character that is not allowed',
        path: ['q'],
      });
    }
  });

// Shapes only; savedHuntProblems() has the limits. shared has no default, so a change can't stop
// sharing a hunt by leaving it out.
export const savedHuntSchema = z
  .strictObject({
    name: z.string().trim(),
    conditions: z.array(conditionSchema),
    q: z
      .string()
      .trim()
      .nullish()
      .transform((text) => text || null),
    range: z.enum(HuntRange),
    shared: z.boolean(),
  })
  .superRefine((hunt, ctx) => {
    for (const { path, message } of savedHuntProblems(hunt)) {
      ctx.addIssue({ code: 'custom', message, path });
    }
  });
