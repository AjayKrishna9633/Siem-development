import { z } from 'zod';
import { AgentArch, AgentOs } from '../../domain/enums/AgentOs.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';
import { AGENT_IDENTIFIER_PATTERN } from '../../domain/policies/agent-identifier.policy.ts';
import { INVENTORY_SECTIONS } from '../../application/types/use-case/agent-inventory.types.ts';
import { INVENTORY_PAGE_MAX } from '../../application/interfaces/services/agent-inventory.interface.ts';

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const agentName = z.string().regex(AGENT_IDENTIFIER_PATTERN, ErrorMessage.AGENT_NAME_INVALID);

export const enrollCommandBodySchema = z.object({
  os: z.enum(AgentOs, 'Choose windows, linux-deb or linux-rpm'),
  arch: optional(z.enum(AgentArch, 'Choose x86_64 or arm64')),
  group: z.string().regex(AGENT_IDENTIFIER_PATTERN, ErrorMessage.AGENT_GROUP_INVALID),
  agentName: optional(agentName),
});

export const enrollmentCheckQuerySchema = z.object({
  agentName: optional(agentName),
  since: z.iso
    .datetime({ offset: true, error: 'since must be an ISO 8601 date and time' })
    .transform((value) => new Date(value)),
});

// A pre-registered agent needs its name up front: Wazuh assigns the key to that name.
export const enrollmentLinkBodySchema = z.object({
  os: z.enum(AgentOs, 'Choose windows, linux-deb or linux-rpm'),
  arch: optional(z.enum(AgentArch, 'Choose x86_64 or arm64')),
  group: z.string().regex(AGENT_IDENTIFIER_PATTERN, ErrorMessage.AGENT_GROUP_INVALID),
  agentName,
});

export const enrollmentLinkParamsSchema = z.object({
  id: z.uuid({ error: 'Not a valid enrollment link id' }),
});

// Wazuh agent ids: "001", "1234".
const wazuhId = z.string().regex(/^\d{3,8}$/, ErrorMessage.AGENT_ID_INVALID);

export const agentParamsSchema = z.object({ id: wazuhId });

export const inventoryParamsSchema = z.object({
  id: wazuhId,
  section: z.enum(INVENTORY_SECTIONS, ErrorMessage.INVENTORY_SECTION_INVALID),
});

// Checked against a real Wazuh 4.14 manager: it answers 400 for ; & * | ^ and for newlines, and
// treats % as a wildcard that matches everything, so those stay out. Unicode letters are fine.
const INVENTORY_SEARCH = /^[\p{L}\p{N} ._\-:/\\+,()@~#'"<>=[\]]+$/u;
export const INVENTORY_SEARCH_MAX = 100;

export const inventorySearch = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() || undefined : value),
  z
    .string()
    .max(INVENTORY_SEARCH_MAX, ErrorMessage.INVENTORY_SEARCH_INVALID)
    .regex(INVENTORY_SEARCH, ErrorMessage.INVENTORY_SEARCH_INVALID)
    // Wazuh reads a leading hyphen as "not matching" and would return the opposite rows.
    .refine((text) => !text.startsWith('-'), ErrorMessage.INVENTORY_SEARCH_LEADING_HYPHEN)
    .optional(),
);

export const INVENTORY_DEFAULT_LIMIT = 50;

// Only the list sections use these; the others ignore them.
export const inventoryQuerySchema = z.object({
  limit: z.coerce
    .number('limit must be a number')
    .int('limit must be a whole number')
    .min(1, `limit must be between 1 and ${INVENTORY_PAGE_MAX}`)
    .max(INVENTORY_PAGE_MAX, `limit must be between 1 and ${INVENTORY_PAGE_MAX}`)
    .default(INVENTORY_DEFAULT_LIMIT),
  offset: z.coerce
    .number('offset must be a number')
    .int('offset must be a whole number')
    .min(0, 'offset must be 0 or more')
    .max(1_000_000, 'offset is too large')
    .default(0),
  search: inventorySearch,
});
