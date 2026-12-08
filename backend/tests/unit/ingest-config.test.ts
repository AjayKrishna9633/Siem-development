import { describe, expect, it } from 'vitest';
import { parseIngestConfig } from '../../src/ingest/config.ts';

const URL = 'postgres://siemple_ingest:secret@postgres:5432/siemple';

describe('parseIngestConfig', () => {
  it('needs only the database URL, and fills in the rest', () => {
    const result = parseIngestConfig({ INGEST_DATABASE_URL: URL });
    expect(result).toEqual({
      ok: true,
      config: {
        NODE_ENV: 'development',
        INGEST_DATABASE_URL: URL,
        INGEST_ALERTS_DIR: '/var/ossec/logs/alerts',
        EVENTS_RETENTION_DAYS: 90,
        INGEST_BATCH_SIZE: 500,
        INGEST_POLL_MS: 1000,
        INGEST_HEALTH_FILE: '/tmp/siemple-ingest-alive',
        LOG_LEVEL: undefined,
      },
    });
  });

  it('treats empty settings as unset, as compose passes them', () => {
    const result = parseIngestConfig({
      INGEST_DATABASE_URL: URL,
      EVENTS_RETENTION_DAYS: '',
      INGEST_ALERTS_DIR: '',
      LOG_LEVEL: '',
    });
    expect(result.ok && result.config.EVENTS_RETENTION_DAYS).toBe(90);
    expect(result.ok && result.config.INGEST_ALERTS_DIR).toBe('/var/ossec/logs/alerts');
  });

  it('refuses a missing database URL and out-of-range numbers', () => {
    const result = parseIngestConfig({ EVENTS_RETENTION_DAYS: '0', INGEST_BATCH_SIZE: '5000' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual([
      'EVENTS_RETENTION_DAYS',
      'INGEST_BATCH_SIZE',
      'INGEST_DATABASE_URL',
    ]);
  });
});
