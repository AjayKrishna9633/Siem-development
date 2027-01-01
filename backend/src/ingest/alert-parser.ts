import { z } from 'zod';
import { normalizeClientIp } from '../domain/policies/client-ip.policy.ts';
import type { IEventRow } from './ingest.types.ts';

export type ParseResult = { ok: true; row: IEventRow } | { ok: false; reason: string };

// A line this long is not an alert Wazuh would write; reading on keeps the pipeline moving.
export const MAX_LINE_BYTES = 1024 * 1024;

const strings = z.array(z.string()).catch([]);
const optionalString = z.string().optional().catch(undefined);

// Only the fields every alert has are required (tests/fixtures/wazuh-alerts/README.md). Rule and
// agent ids are matched against the column sizes rather than cut, since a cut id would point at
// the wrong rule or agent.
const alertSchema = z.object({
  timestamp: z.string(),
  id: z.string().min(1).max(64),
  rule: z.object({
    id: z.union([z.string(), z.number()]).transform(String).pipe(z.string().min(1).max(16)),
    level: z.number().int().min(0).max(16),
    description: optionalString,
    groups: strings,
    mitre: z
      .object({ id: strings.optional(), tactic: strings.optional() })
      .optional()
      .catch(undefined),
  }),
  agent: z.object({
    id: z.string().min(1).max(16),
    name: z.string().min(1),
    ip: optionalString,
  }),
  manager: z.object({ name: z.string().min(1) }),
  decoder: z.object({ name: z.string().min(1) }),
  location: z.string(),
  data: z
    .object({
      srcip: optionalString,
      srcuser: optionalString,
      dstuser: optionalString,
      // Windows events carry them here instead.
      win: z
        .object({
          eventdata: z.object({
            ipAddress: optionalString,
            subjectUserName: optionalString,
            targetUserName: optionalString,
          }),
        })
        .optional()
        .catch(undefined),
    })
    .optional()
    .catch(undefined),
});

const cut = (value: string | undefined, max: number): string | null =>
  value === undefined || value === '' ? null : value.slice(0, max);

// Windows writes "-" for a value it doesn't have.
const windowsValue = (value: string | undefined): string | undefined =>
  value?.trim() === '-' ? undefined : value;

// Postgres text and jsonb refuse U+0000 and lone surrogates; a rejected row would stall ingest.
const storable = (text: string): string =>
  text.replaceAll('\0', '\uFFFD').replace(/\p{Surrogate}/gu, '\uFFFD');

const storableJson = (value: unknown): unknown => {
  if (typeof value === 'string') return storable(value);
  if (Array.isArray(value)) return value.map(storableJson);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [storable(k), storableJson(v)]),
    );
  }
  return value;
};

export const parseAlertLine = (line: string): ParseResult => {
  if (Buffer.byteLength(line) > MAX_LINE_BYTES) return { ok: false, reason: 'line too long' };
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return { ok: false, reason: 'not JSON' };
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    return { ok: false, reason: 'not a JSON object' };
  }
  const event = storableJson(json) as Record<string, unknown>;
  const parsed = alertSchema.safeParse(event);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, reason: `invalid ${issue?.path.join('.') || 'alert'}` };
  }
  const a = parsed.data;
  const win = a.data?.win?.eventdata;
  const ms = Date.parse(a.timestamp);
  if (Number.isNaN(ms)) return { ok: false, reason: 'invalid timestamp' };

  return {
    ok: true,
    row: {
      eventTime: new Date(ms),
      alertId: a.id,
      ruleId: a.rule.id,
      ruleLevel: a.rule.level,
      ruleDescription: a.rule.description ?? null,
      ruleGroups: a.rule.groups,
      mitreIds: a.rule.mitre?.id ?? [],
      mitreTactics: a.rule.mitre?.tactic ?? [],
      agentId: a.agent.id,
      agentName: a.agent.name.slice(0, 255),
      agentIp: cut(a.agent.ip, 64),
      managerName: a.manager.name.slice(0, 255),
      decoder: a.decoder.name.slice(0, 255),
      location: a.location,
      srcIp: cut(a.data?.srcip, 64) ?? normalizeClientIp(cut(windowsValue(win?.ipAddress), 64)),
      srcUser: cut(a.data?.srcuser, 255) ?? cut(windowsValue(win?.subjectUserName), 255),
      dstUser: cut(a.data?.dstuser, 255) ?? cut(windowsValue(win?.targetUserName), 255),
      event,
    },
  };
};
