import { z } from 'zod';

// One row of security_events, built from one line of alerts.json.
export interface IEventRow {
  eventTime: Date;
  alertId: string;
  ruleId: string;
  ruleLevel: number;
  ruleDescription: string | null;
  ruleGroups: string[];
  mitreIds: string[];
  mitreTactics: string[];
  agentId: string;
  agentName: string;
  agentIp: string | null;
  managerName: string;
  decoder: string;
  location: string;
  srcIp: string | null;
  srcUser: string | null;
  dstUser: string | null;
  // The whole alert as Wazuh wrote it (minus NUL characters, which Postgres can't store).
  event: Record<string, unknown>;
}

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
    .object({ srcip: optionalString, srcuser: optionalString, dstuser: optionalString })
    .optional()
    .catch(undefined),
});

const cut = (value: string | undefined, max: number): string | null =>
  value === undefined || value === '' ? null : value.slice(0, max);

// Postgres text and jsonb can't hold U+0000. Logs occasionally contain it; replace it rather than
// lose the alert.
const withoutNul = (value: unknown): unknown => {
  if (typeof value === 'string') return value.includes('\0') ? value.replaceAll('\0', '�') : value;
  if (Array.isArray(value)) return value.map(withoutNul);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutNul(v)]));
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
  const event = withoutNul(json) as Record<string, unknown>;
  const parsed = alertSchema.safeParse(event);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, reason: `invalid ${issue?.path.join('.') || 'alert'}` };
  }
  const a = parsed.data;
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
      srcIp: cut(a.data?.srcip, 64),
      srcUser: cut(a.data?.srcuser, 255),
      dstUser: cut(a.data?.dstuser, 255),
      event,
    },
  };
};
