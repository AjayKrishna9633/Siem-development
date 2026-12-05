import { z } from 'zod';

const intSetting = (fallback: number, min: number, max: number) =>
  z.preprocess(
    (v) => (v === '' || v === undefined ? fallback : v),
    z.coerce.number().int().min(min).max(max),
  );

// The ingest service's own settings. Like the enrollment service it knows none of the API's
// secrets, and it has no Wazuh credentials: it only reads the manager's alert files.
const ingestConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Connects as siemple_ingest, never as the database owner.
  INGEST_DATABASE_URL: z.string().startsWith('postgres'),
  // The manager's alerts folder (alerts.json and the dated YYYY/Mon/ folders), mounted read-only.
  INGEST_ALERTS_DIR: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().default('/var/ossec/logs/alerts'),
  ),
  // Events older than this many days are skipped: the API drops them anyway.
  EVENTS_RETENTION_DAYS: intSetting(90, 1, 3650),
  // Lines per transaction, and how often to look for new lines when idle.
  INGEST_BATCH_SIZE: intSetting(500, 1, 2000),
  INGEST_POLL_MS: intSetting(1000, 100, 60_000),
  // Touched after every loop; the container's health check reads its age.
  INGEST_HEALTH_FILE: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().default('/tmp/siemple-ingest-alive'),
  ),
  LOG_LEVEL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  ),
});

export type IngestConfig = z.infer<typeof ingestConfigSchema>;

export type IngestConfigResult =
  { ok: true; config: IngestConfig } | { ok: false; errors: Record<string, string[] | undefined> };

export const parseIngestConfig = (source: NodeJS.ProcessEnv): IngestConfigResult => {
  const parsed = ingestConfigSchema.safeParse(source);
  return parsed.success
    ? { ok: true, config: parsed.data }
    : { ok: false, errors: z.flattenError(parsed.error).fieldErrors };
};
