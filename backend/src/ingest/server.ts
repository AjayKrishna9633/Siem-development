import 'dotenv/config';
import { writeFile } from 'node:fs/promises';
import pg from 'pg';
import { parseIngestConfig } from './config.ts';
import { Ingester } from './ingester.ts';
import { PostgresEventSink } from './event-sink.ts';
import { connectWithRetry } from '../infrastructure/database/connect-with-retry.ts';
import { createRootLogger, PinoLogger } from '../infrastructure/logging/pino-logger.ts';

const result = parseIngestConfig(process.env);
if (!result.ok) {
  new PinoLogger(
    createRootLogger({ service: 'siemple-ingest', level: 'error', pretty: false }),
  ).error('Invalid environment variables', { errors: result.errors });
  process.exit(1);
}
const { config } = result;

const logger = new PinoLogger(
  createRootLogger({
    service: 'siemple-ingest',
    level: config.LOG_LEVEL ?? (config.NODE_ENV === 'test' ? 'silent' : 'info'),
    pretty: config.NODE_ENV === 'development',
  }),
);

// Logged when this much of the current file is waiting to be stored.
const BEHIND_WARNING_BYTES = 50 * 1024 * 1024;
const STATS_INTERVAL_MS = 60_000;
const MAX_BACKOFF_MS = 30_000;

const pool = new pg.Pool({
  connectionString: config.INGEST_DATABASE_URL,
  max: 2,
  application_name: 'siemple-ingest',
});
pool.on('error', (err) => logger.warn('Idle database connection failed', { reason: err.message }));
await connectWithRetry(() => pool.query('SELECT 1'), logger);
logger.info('Database connected', { alertsDir: config.INGEST_ALERTS_DIR });

const ingester = new Ingester(new PostgresEventSink(pool), {
  alertsDir: config.INGEST_ALERTS_DIR,
  batchSize: config.INGEST_BATCH_SIZE,
  retentionDays: config.EVENTS_RETENTION_DAYS,
  now: () => new Date(),
  logger,
});

// Not unref'd: while idle, this timer is all that keeps the process alive (the database pool
// closes its idle connections after 10 s).
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// The health check reads this file's age. It is only touched after a step that worked, so the
// container turns unhealthy when the database stays unreachable.
const touchHealthFile = () =>
  writeFile(config.INGEST_HEALTH_FILE, String(Date.now())).catch(() => {});

let stopping = false;
let lastStats = { ...ingester.stats };
let lastStatsAt = Date.now();

// One line a minute, whether or not anything arrived: the monitoring profile's "ingest stopped"
// alert fires when these lines stop. Grafana's rules match these two messages.
const logStats = async () => {
  const stats = { ...ingester.stats };
  const position = await ingester.position();
  const lastMinute = Object.fromEntries(
    Object.entries(stats).map(([k, v]) => [k, v - lastStats[k as keyof typeof stats]]),
  );
  if ((position.behindBytes ?? 0) > BEHIND_WARNING_BYTES) {
    logger.warn('Ingest is falling behind', { lastMinute, ...position });
  } else {
    logger.info('Ingest status', { lastMinute, ...position });
  }
  lastStats = stats;
};

const run = async () => {
  let backoffMs = 1_000;
  while (!stopping) {
    try {
      const step = await ingester.step();
      backoffMs = 1_000;
      await touchHealthFile();
      if (step !== 'progress') await sleep(config.INGEST_POLL_MS);
    } catch (err) {
      logger.error('Storing alerts failed; retrying from the last stored position', {
        reason: err instanceof Error ? err.message : 'unknown',
        retryInMs: backoffMs,
      });
      await sleep(backoffMs);
      backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
    }
    if (Date.now() - lastStatsAt >= STATS_INTERVAL_MS) {
      lastStatsAt = Date.now();
      await logStats().catch(() => {});
    }
  }
};

const done = run();

const shutdown = (signal: NodeJS.Signals) => {
  if (stopping) return;
  stopping = true;
  logger.info('Shutting down', { signal });
  setTimeout(() => process.exit(1), 10_000).unref();
  void done
    .then(() => ingester.close())
    .then(() => pool.end())
    .then(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
