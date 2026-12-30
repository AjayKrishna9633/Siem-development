import { z } from 'zod';
import { SCA_POLICY_ID } from '../../domain/constants/sca-frameworks.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';
import { agentParamsSchema, inventoryQuerySchema, inventorySearch } from './agents.schema.ts';

// /api/agents/:id/sca/:policyId/checks and /history. The policy id ends up in the Wazuh URL, so it only takes
// what Wazuh's own policy ids use.
export const scaChecksParamsSchema = agentParamsSchema.extend({
  policyId: z.string().regex(SCA_POLICY_ID, ErrorMessage.SCA_POLICY_ID_INVALID),
});

// Wazuh calls the third value "not applicable"; the API uses one token, safe in a URL.
export const SCA_RESULTS = ['passed', 'failed', 'not_applicable'] as const;

// Paging and search as on the inventory tabs, plus the result filter. An empty `result=` means
// no filter. An unknown value is refused here: Wazuh would answer with an empty list.
export const scaChecksQuerySchema = inventoryQuerySchema.extend({
  search: inventorySearch,
  result: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.enum(SCA_RESULTS, ErrorMessage.SCA_RESULT_INVALID).optional(),
  ),
  // One check by id, for a link to a check that is not on the page.
  id: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.coerce
      .number('id must be a number')
      .int('id must be a whole number')
      .min(0)
      .max(2_000_000_000)
      .optional(),
  ),
});

// How far back the score history goes.
export const scaHistoryQuerySchema = z.object({
  days: z
    .enum(['30', '90', '365'], ErrorMessage.SCA_HISTORY_DAYS_INVALID)
    .default('90')
    .transform(Number),
});
