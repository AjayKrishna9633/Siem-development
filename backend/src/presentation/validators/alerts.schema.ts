import { z } from 'zod';
import { ALERT_LIMITS } from '../../domain/constants/alerts.ts';
import { AlertSeverity } from '../../domain/enums/AlertSeverity.ts';
import { AlertStatus } from '../../domain/enums/AlertStatus.ts';
import { MITRE_TECHNIQUE_ID, WAZUH_AGENT_ID } from '../../domain/constants/events.ts';

const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(blankToUndefined, schema.optional());

// status=new,acknowledged or status=new&status=acknowledged.
const listOf = <T extends z.ZodType>(item: T) =>
  z.preprocess((value) => {
    const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : value;
    if (!Array.isArray(raw)) return raw;
    const items = raw.map((v) => (typeof v === 'string' ? v.trim() : v)).filter((v) => v !== '');
    return items.length ? items : undefined;
  }, z.array(item).max(10).optional());

const flag = z.preprocess(
  (value) => (value === 'true' ? true : value === 'false' ? false : blankToUndefined(value)),
  z.boolean('Use true or false').optional(),
);

const dateField = z.iso
  .datetime({ offset: true, error: 'Use an ISO 8601 date and time, e.g. 2026-12-08T10:00:00Z' })
  .transform((value) => new Date(value));

const statusField = z.enum(
  AlertStatus,
  'status is new, acknowledged, investigating, resolved or false_positive',
);
const severityField = z.enum(AlertSeverity, 'severity is low, medium, high or critical');
const versionField = z.number('version is required').int().min(0);

const filterFields = {
  status: listOf(statusField),
  severity: listOf(severityField),
  agentId: optional(z.string().regex(WAZUH_AGENT_ID, 'agentId is a Wazuh agent id, e.g. 001')),
  rule: optional(z.uuid('rule is a detection rule id')),
  assigneeId: optional(z.uuid('assigneeId is a user id')),
  mine: flag,
  unassigned: flag,
  escalated: flag,
  from: optional(dateField),
  to: optional(dateField),
};

const hasOneOwner = (q: { mine?: boolean; unassigned?: boolean; assigneeId?: string }): boolean =>
  [q.mine, q.unassigned, q.assigneeId !== undefined].filter(Boolean).length <= 1;
const ownerProblem = { message: 'Use one of mine, unassigned or assigneeId', path: ['assigneeId'] };

export const listAlertsQuerySchema = z
  .object({
    ...filterFields,
    mitre: optional(
      z
        .string()
        .regex(MITRE_TECHNIQUE_ID, 'mitre is a MITRE technique id, e.g. T1110 or T1110.001'),
    ),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(ALERT_LIMITS.MAX_PAGE_SIZE)
      .default(ALERT_LIMITS.DEFAULT_PAGE_SIZE),
    cursor: optional(z.string().max(512)),
  })
  .refine(hasOneOwner, ownerProblem);

export const countAlertTechniquesQuerySchema = z
  .object(filterFields)
  .refine(hasOneOwner, ownerProblem);

export const listAlertEventsQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(ALERT_LIMITS.MAX_EVENT_PAGE_SIZE)
    .default(ALERT_LIMITS.DEFAULT_EVENT_PAGE_SIZE),
  cursor: optional(z.string().max(512)),
});

export const changeAlertStatusSchema = z.strictObject({
  status: statusField,
  version: versionField,
});

export const assignAlertSchema = z.strictObject({
  assigneeId: z.uuid('assigneeId is a user id').nullable(),
  version: versionField,
});

export const escalateAlertSchema = z.strictObject({ version: versionField });

export const addAlertNoteSchema = z.strictObject({
  body: z
    .string('body is required')
    .trim()
    .min(1, 'Write a note')
    .max(
      ALERT_LIMITS.MAX_NOTE_LENGTH,
      `A note can be at most ${ALERT_LIMITS.MAX_NOTE_LENGTH} characters`,
    ),
});
