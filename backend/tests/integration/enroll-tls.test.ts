import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import https from 'node:https';
import tls from 'node:tls';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEnrollApp } from '../../src/enroll/app.ts';
import { certificatePins, pinnedOneLinerTls } from '../../src/shared/agent-install/tls-pin.ts';
import { AesGcmSecretCipher } from '../../src/infrastructure/services/aes-gcm-secret-cipher.service.ts';
import { PinoLogger, createRootLogger } from '../../src/infrastructure/logging/pino-logger.ts';

// The enrollment app behind the same HTTPS server enroll/server.ts builds, with the test
// certificate. The database is a stand-in: these tests are about the TLS layer.
const FIXTURES = join(import.meta.dirname, '../fixtures/enroll-tls');
const cert = readFileSync(join(FIXTURES, 'test-cert.pem'), 'utf8');
const key = readFileSync(join(FIXTURES, 'test-key.pem'), 'utf8');
const pins = certificatePins(cert);

const fakeDb = { query: async () => [{ ok: 1 }] } as unknown as DataSource;

describe('the enrollment service over HTTPS', () => {
  let server: https.Server;
  let port: number;

  beforeAll(async () => {
    const app = createEnrollApp({
      db: fakeDb,
      logger: new PinoLogger(createRootLogger({ service: 'test', level: 'silent', pretty: false })),
      cipher: new AesGcmSecretCipher(Buffer.alloc(32, 7).toString('base64'), 'ENROLL_KEY_SECRET'),
      managerAddress: '127.0.0.1',
      publicUrl: 'https://127.0.0.1:8443',
      tls: pinnedOneLinerTls(pins),
    });
    server = https.createServer({ cert, key, minVersion: 'TLSv1.2' }, app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const peer = (options: tls.ConnectionOptions = {}) =>
    new Promise<tls.TLSSocket>((resolve, reject) => {
      const socket = tls.connect({
        host: '127.0.0.1',
        port,
        rejectUnauthorized: false,
        ...options,
      });
      socket.once('secureConnect', () => resolve(socket));
      socket.once('error', reject);
    });

  it('presents the certificate whose public key the commands pin', async () => {
    const socket = await peer();
    const presented = socket.getPeerX509Certificate();
    socket.end();
    const spki = presented?.publicKey.export({ type: 'spki', format: 'der' });
    expect(
      createHash('sha256')
        .update(spki as Buffer)
        .digest('base64'),
    ).toBe(pins.publicKeySha256);
    expect(presented?.fingerprint256).toBe(pins.fingerprint);
  });

  it('accepts a client that checks the pin, and a pin check rejects any other key', async () => {
    const checkPin = (expected: string) => (_host: string, certificate: tls.PeerCertificate) =>
      createHash('sha256')
        .update(certificate.pubkey ?? Buffer.alloc(0))
        .digest('base64') === expected
        ? undefined
        : new Error('pin mismatch');

    const good = await peer({ checkServerIdentity: checkPin(pins.publicKeySha256) });
    good.end();
    // rejectUnauthorized must be on for Node to act on checkServerIdentity's verdict; the
    // self-signed chain is accepted through ca, the way curl's --insecure skips it.
    await expect(
      peer({
        rejectUnauthorized: true,
        ca: cert,
        checkServerIdentity: checkPin('A'.repeat(43) + '='),
      }),
    ).rejects.toThrow(/pin mismatch/);
  });

  it('refuses TLS 1.1 and older', async () => {
    await expect(peer({ maxVersion: 'TLSv1.1', minVersion: 'TLSv1' })).rejects.toThrow();
  });

  it('answers its health check over HTTPS', async () => {
    const status = await new Promise<number>((resolve, reject) => {
      https
        .get(
          { host: '127.0.0.1', port, path: '/enroll/health', rejectUnauthorized: false },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        )
        .on('error', reject);
    });
    expect(status).toBe(200);
  });
});
