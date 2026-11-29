import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { certificatePins, pinnedOneLinerTls } from '../../src/shared/agent-install/tls-pin.ts';
import { buildOneLiner } from '../../src/shared/agent-install/one-liner.ts';
import { readCertificateFingerprint } from '../../src/infrastructure/services/certificate-fingerprint.ts';
import { AgentOs } from '../../src/domain/enums/AgentOs.ts';

// A throwaway certificate made for these tests; the expected values were computed with the
// openssl command line, independently of the code under test.
const FIXTURES = join(import.meta.dirname, '../fixtures/enroll-tls');
const CERT = readFileSync(join(FIXTURES, 'test-cert.pem'), 'utf8');
const SPKI_SHA256 = 'xya09dx5KrYB/k6zQd9QCraIF+5ozsvBGFHWWACWElc=';
const CERT_SHA256 = '8A6E159B156D1F7CB8EF4E91DCB486B8E691E3E0A781FD2BC72ABEE05E04024E';
const FINGERPRINT =
  '8A:6E:15:9B:15:6D:1F:7C:B8:EF:4E:91:DC:B4:86:B8:E6:91:E3:E0:A7:81:FD:2B:C7:2A:BE:E0:5E:04:02:4E';
const URL = `https://192.168.1.20:8443/e/${'ab'.repeat(32)}/script?os=linux-deb&arch=x86_64`;

describe('certificate pins', () => {
  it('match what openssl computes for the same certificate', () => {
    expect(certificatePins(CERT)).toEqual({
      publicKeySha256: SPKI_SHA256,
      certificateSha256: CERT_SHA256,
      fingerprint: FINGERPRINT,
    });
  });

  it('refuse something that is not a certificate', () => {
    expect(() => certificatePins('not a certificate')).toThrow();
  });
});

describe('pinned one-liners', () => {
  const tls = pinnedOneLinerTls(certificatePins(CERT));

  it('make curl insist on the public key, whatever the certificate chain says', () => {
    expect(buildOneLiner(AgentOs.LINUX_DEB, URL, tls)).toBe(
      `curl -fsSL --insecure --pinnedpubkey 'sha256//${SPKI_SHA256}' -o siemple-agent.sh '${URL}' && sudo bash siemple-agent.sh`,
    );
  });

  it('make PowerShell accept only the certificate with this SHA-256, before downloading', () => {
    const line = buildOneLiner(
      AgentOs.WINDOWS,
      URL.replace('linux-deb&arch=x86_64', 'windows'),
      tls,
    );
    const [protocol, callback, download, run] = line.split('; ');
    expect(protocol).toBe(
      '[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12',
    );
    expect(callback).toBe(
      "[Net.ServicePointManager]::ServerCertificateValidationCallback = { param($s, $c) [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($c.GetRawCertData())).Replace('-', '') -eq " +
        `'${CERT_SHA256}' }`,
    );
    expect(download).toMatch(/^Invoke-WebRequest -Uri /);
    expect(run).toBe('powershell -ExecutionPolicy Bypass -File .\\siemple-agent.ps1');
  });
});

describe('the API reading the certificate fingerprint', () => {
  it('reads it from the mounted certificate', () => {
    expect(readCertificateFingerprint(join(FIXTURES, 'test-cert.pem'))).toBe(FINGERPRINT);
  });

  it.each([
    ['no file configured', undefined],
    ['a missing file', join(FIXTURES, 'missing.pem')],
    ['a file that is not a certificate', join(FIXTURES, 'test-key.pem')],
  ])('answers null for %s', (_label, file) => {
    expect(readCertificateFingerprint(file)).toBeNull();
  });
});
