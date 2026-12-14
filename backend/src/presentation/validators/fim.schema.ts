import { z } from 'zod';
import { EVENT_QUERY_LIMITS, WAZUH_AGENT_ID } from '../../domain/constants/events.ts';
import { inventoryQuerySchema, inventorySearch } from './agents.schema.ts';

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    schema.optional(),
  );

const dateField = z.iso
  .datetime({ offset: true, error: 'Use an ISO 8601 date and time, e.g. 2026-12-08T10:00:00Z' })
  .transform((value) => new Date(value));

// A path as Wazuh writes it: Linux (/etc/ssh/sshd_config), Windows (c:\windows\...) or a
// registry entry (HKEY_LOCAL_MACHINE\...).
// No control characters; long enough for any real path.
export const pathText = z
  .string()
  .max(1024)
  .refine(
    (v) => [...v].every((ch) => ch.charCodeAt(0) >= 0x20),
    'A path cannot contain control characters',
  )
  .refine(
    (v) => v.startsWith('/') || /^([A-Za-z]:|HKEY_[A-Z_]+)\\/.test(v),
    'Use a full path, e.g. /etc/ssh/sshd_config',
  );

// A folder always ends with its separator, so /etc/ssh doesn't also match /etc/sshd.
const folderText = pathText.transform((v) =>
  v.endsWith('/') || v.endsWith('\\') ? v : `${v}${v.includes('\\') ? '\\' : '/'}`,
);

export const listFimChangesQuerySchema = z
  .object({
    from: optional(dateField),
    to: optional(dateField),
    agentId: optional(z.string().regex(WAZUH_AGENT_ID, 'agentId is a Wazuh agent id, e.g. 001')),
    change: optional(
      z.enum(['added', 'modified', 'deleted'], 'change is added, modified or deleted'),
    ),
    path: optional(pathText),
    folder: optional(folderText),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(EVENT_QUERY_LIMITS.MAX_PAGE_SIZE)
      .default(EVENT_QUERY_LIMITS.DEFAULT_PAGE_SIZE),
    cursor: optional(z.string().max(512)),
  })
  .refine((q) => !(q.path && q.folder), {
    message: 'Give a path or a folder, not both',
    path: ['folder'],
  });

// The agent's Files tab: paging like the inventory tabs, `search` for part of a path (same rules
// as inventory search, since Wazuh reads it the same way) and `file` for one exact path.
export const agentFimFilesQuerySchema = inventoryQuerySchema.extend({
  search: inventorySearch,
  file: z.preprocess((v) => (v === '' ? undefined : v), pathText.optional()),
});
