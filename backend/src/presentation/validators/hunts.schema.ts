import { z } from 'zod';
import { RuleSource } from '../../domain/enums/DetectionRule.ts';
import { conditionProblems } from '../../domain/policies/rule-conditions.policy.ts';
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
