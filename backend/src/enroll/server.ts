import 'dotenv/config';
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { parseEnrollConfig } from './config.ts';
import { createEnrollDataSource } from './data-source.ts';
import { createEnrollApp } from './app.ts';
import { readDefaultGateway } from './gateway.ts';
import { connectWithRetry } from '../infrastructure/database/connect-with-retry.ts';
import { createRootLogger, PinoLogger } from '../infrastructure/logging/pino-logger.ts';
import { AesGcmSecretCipher } from '../infrastructure/services/aes-gcm-secret-cipher.service.ts';
import { defaultEnrollPublicUrl } from '../domain/policies/enrollment-link.policy.ts';
import { certificatePins, pinnedOneLinerTls } from '../shared/agent-install/tls-pin.ts';
import { NO_TLS_PINNING } from '../shared/agent-install/agent-install.constants.ts';
import { DEFAULT_ENROLL_LIMITS } from './enroll.constants.ts';

const result = parseEnrollConfig(process.env);
if (!result.ok) {
  // The config sets the log level, so this one message uses a plain logger.
  new PinoLogger(
    createRootLogger({ service: 'siemple-enroll', level: 'error', pretty: false }),
  ).error('Invalid environment variables', { errors: result.errors });
  process.exit(1);
}
const { config } = result;

const logger = new PinoLogger(
  createRootLogger({
    service: 'siemple-enroll',
    level: config.LOG_LEVEL ?? (config.NODE_ENV === 'test' ? 'silent' : 'info'),
    pretty: config.NODE_ENV === 'development',
  }),
);

if (!config.WAZUH_PUBLIC_ADDRESS) {
  logger.warn('WAZUH_PUBLIC_ADDRESS is not set: install scripts cannot be built until it is');
}

// Read once at start-up: a renewed certificate takes effect when the container is recreated,
// which `install.sh enroll-cert --renew` does.
const tls =
  config.ENROLL_TLS_CERT_FILE && config.ENROLL_TLS_KEY_FILE
    ? {
        cert: readFileSync(config.ENROLL_TLS_CERT_FILE, 'utf8'),
        key: readFileSync(config.ENROLL_TLS_KEY_FILE, 'utf8'),
      }
    : null;
const pins = tls ? certificatePins(tls.cert) : null;
if (pins) logger.info('Serving HTTPS', { certificateFingerprint: pins.fingerprint });
else logger.warn('ENROLL_TLS_CERT_FILE is not set: serving plain HTTP (development only)');

const db = createEnrollDataSource(config.ENROLL_DATABASE_URL);
await connectWithRetry(() => db.initialize(), logger);
logger.info('Database connected');

const app = createEnrollApp({
  db,
  logger,
  cipher: new AesGcmSecretCipher(config.ENROLL_KEY_SECRET, 'ENROLL_KEY_SECRET'),
  managerAddress: config.WAZUH_PUBLIC_ADDRESS,
  publicUrl: config.ENROLL_PUBLIC_URL ?? defaultEnrollPublicUrl(config.WAZUH_PUBLIC_ADDRESS),
  tls: pins ? pinnedOneLinerTls(pins) : NO_TLS_PINNING,
  limits: {
    status: { ...DEFAULT_ENROLL_LIMITS.status, limit: config.ENROLL_RATE_LIMIT_STATUS },
    page: { ...DEFAULT_ENROLL_LIMITS.page, limit: config.ENROLL_RATE_LIMIT_PAGE },
    script: { ...DEFAULT_ENROLL_LIMITS.script, limit: config.ENROLL_RATE_LIMIT_SCRIPT },
  },
  gatewayIp: readDefaultGateway(),
});

const server = tls
  ? https.createServer({ cert: tls.cert, key: tls.key, minVersion: 'TLSv1.2' }, app)
  : http.createServer(app);
server.on('error', (err) => {
  logger.error('Enrollment service failed to start', { port: config.ENROLL_PORT, err });
  process.exit(1);
});
server.listen(config.ENROLL_PORT, () => {
  logger.info('Enrollment service listening', { port: config.ENROLL_PORT, https: tls !== null });
});

let shuttingDown = false;
const shutdown = (signal: NodeJS.Signals) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Shutting down', { signal });
  server.close(async () => {
    if (db.isInitialized) await db.destroy();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
