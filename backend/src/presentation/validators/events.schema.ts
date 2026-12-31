import { z } from 'zod';
import {
  EVENT_QUERY_LIMITS,
  MITRE_TECHNIQUE_ID,
  WAZUH_AGENT_ID,
  WAZUH_RULE_GROUP,
  WAZUH_RULE_ID,
} from '../../domain/constants/events.ts';

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    schema.optional(),
  );

const dateField = z.iso
  .datetime({ offset: true, error: 'Use an ISO 8601 date and time, e.g. 2026-12-05T10:00:00Z' })
  .transform((value) => new Date(value));

// What every search over events takes; a threat hunt too.
export const eventPageFields = {
  from: optional(dateField),
  to: optional(dateField),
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
};

export const listEventsQuerySchema = z.object({
  ...eventPageFields,
  agentId: optional(z.string().regex(WAZUH_AGENT_ID, 'agentId is a Wazuh agent id, e.g. 001')),
  minLevel: optional(z.coerce.number().int().min(0).max(16)),
  ruleId: optional(z.string().regex(WAZUH_RULE_ID, 'ruleId is a Wazuh rule id, e.g. 5712')),
  group: optional(
    z.string().regex(WAZUH_RULE_GROUP, 'group is a Wazuh rule group, e.g. authentication_failed'),
  ),
  mitre: optional(
    z.string().regex(MITRE_TECHNIQUE_ID, 'mitre is a MITRE technique id, e.g. T1110 or T1110.001'),
  ),
});

// Event ids are bigints.
export const eventIdSchema = z.string().regex(/^[1-9]\d{0,18}$/);
