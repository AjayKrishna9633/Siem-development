import { z } from 'zod';
import {
  EVENT_QUERY_LIMITS,
  MITRE_TECHNIQUE_ID,
  WAZUH_AGENT_ID,
  WAZUH_RULE_GROUP,
  WAZUH_RULE_ID,
} from '../../domain/constants/events.ts';
import { dateField, optional } from './common.schema.ts';

export const listEventsQuerySchema = z.object({
  from: optional(dateField),
  to: optional(dateField),
  agentId: optional(z.string().regex(WAZUH_AGENT_ID, 'agentId is a Wazuh agent id, e.g. 001')),
  minLevel: optional(z.coerce.number().int().min(0).max(16)),
  ruleId: optional(z.string().regex(WAZUH_RULE_ID, 'ruleId is a Wazuh rule id, e.g. 5712')),
  group: optional(
    z.string().regex(WAZUH_RULE_GROUP, 'group is a Wazuh rule group, e.g. authentication_failed'),
  ),
  mitre: optional(
    z.string().regex(MITRE_TECHNIQUE_ID, 'mitre is a MITRE technique id, e.g. T1110 or T1110.001'),
  ),
  q: optional(
    z
      .string()
      .trim()
      .min(
        EVENT_QUERY_LIMITS.MIN_SEARCH_LENGTH,
        `Search for at least ${EVENT_QUERY_LIMITS.MIN_SEARCH_LENGTH} characters`,
      )
      .max(EVENT_QUERY_LIMITS.MAX_SEARCH_LENGTH),
  ),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(EVENT_QUERY_LIMITS.MAX_PAGE_SIZE)
    .default(EVENT_QUERY_LIMITS.DEFAULT_PAGE_SIZE),
  cursor: optional(z.string().max(512)),
});

// Event ids are bigints.
export const eventIdSchema = z.string().regex(/^[1-9]\d{0,18}$/);
