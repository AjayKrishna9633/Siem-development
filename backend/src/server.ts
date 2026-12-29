import app from './app.ts';
import { appOrigin, env } from './config/env.config.ts';
import { AppDataSource } from './infrastructure/database/data-source.ts';
import { connectWithRetry } from './infrastructure/database/connect-with-retry.ts';
import {
  issueSetupToken,
  mailTransports,
  pendingAgentSyncJob,
  alertCreationJob,
  detectionRulesJob,
  alertNotificationJob,
  alertNotificationCleanupJob,
  channelHealthMonitorJob,
  eventPartitionJob,
  collectionBaselineJob,
  scaScoreSyncJob,
  scaScoreCleanupJob,
  redisClient,
} from './infrastructure/di/index.ts';
import { logger } from './infrastructure/logging/logger.ts';
import { printSetupTokenBanner } from './cli/setup-banner.ts';
import { syncEnrollRolePassword } from './infrastructure/database/enroll-role.ts';
import { syncIngestRolePassword } from './infrastructure/database/ingest-role.ts';

await connectWithRetry(() => AppDataSource.initialize(), logger);
const [row] = await AppDataSource.query<{ now: Date }[]>('SELECT now()');
logger.info('Database connected', { databaseTime: row?.now.toISOString() });

const applied = await AppDataSource.runMigrations({ transaction: 'each' });
for (const migration of applied) logger.info('Migration applied', { migration: migration.name });
await syncEnrollRolePassword(AppDataSource, env.ENROLL_DB_PASSWORD, logger);
await syncIngestRolePassword(AppDataSource, env.INGEST_DB_PASSWORD, logger);

const setup = await issueSetupToken.execute({ replaceExisting: true });
if (setup.status === 'issued') printSetupTokenBanner(setup.token, setup.expiresAt, appOrigin);

const emailSource = await mailTransports.source().catch(() => 'none' as const);
if (emailSource === 'none') {
  logger.info('Email is not configured: invite and reset links will be shown to admins to pass on');
} else {
  logger.info('Email is configured', { source: emailSource });
}

redisClient.connect().catch(() => {});

const server = app.listen(env.PORT, (err?: Error) => {
  if (err) {
    logger.error('Server failed to start', { port: env.PORT, err });
    process.exit(1);
  }
  logger.info('Server listening', { port: env.PORT });
  // Marks pre-registered agents connected, and expires (and removes from Wazuh) unused ones.
  pendingAgentSyncJob.start();
  // Turns new events at or above the alert threshold into alerts, grouping repeats.
  alertCreationJob.start();
  // Raises alerts from SIEMple's own detection rules.
  detectionRulesJob.start();
  // Sends queued alert notifications by email and Telegram, with retries.
  alertNotificationJob.start();
  // Removes sent and failed alert notifications older than ALERT_NOTIFICATION_RETENTION_DAYS.
  alertNotificationCleanupJob.start();
  // Tells the recipients, through the other channel, when a channel stops delivering.
  channelHealthMonitorJob.start();
  // Creates the coming days' event partitions and drops those past EVENTS_RETENTION_DAYS.
  eventPartitionJob.start();
  // Keeps SIEMple's agent baseline (log collection and file watching) in the 'default' agent group's agent.conf.
  collectionBaselineJob.start();
  // Saves each agent's SCA results, so the dashboard needn't ask Wazuh about every agent.
  scaScoreSyncJob.start();
  // Removes SCA scores not seen in Wazuh for SCA_SCORE_RETENTION_DAYS.
  scaScoreCleanupJob.start();
});

let shuttingDown = false;

const shutdown = async (signal: NodeJS.Signals) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Shutting down', { signal });

  const forceExit = setTimeout(() => {
    logger.error('Shutdown timed out, forcing exit');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  pendingAgentSyncJob.stop();
  alertCreationJob.stop();
  detectionRulesJob.stop();
  alertNotificationJob.stop();
  alertNotificationCleanupJob.stop();
  channelHealthMonitorJob.stop();
  eventPartitionJob.stop();
  collectionBaselineJob.stop();
  scaScoreSyncJob.stop();
  scaScoreCleanupJob.stop();
  try {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
    if (redisClient.status === 'ready') await redisClient.quit();
    else redisClient.disconnect();
    process.exit(0);
  } catch (err) {
    logger.error('Shutdown failed', { err });
    process.exit(1);
  }
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
