import { readFileSync } from 'node:fs';
import { certificatePins } from '../../shared/agent-install/tls-pin.ts';

// Read on every call, so a renewed certificate shows without restarting the API. Null when the
// file isn't there (a development setup without TLS) or isn't a certificate.
export const readCertificateFingerprint = (file: string | undefined): string | null => {
  if (!file) return null;
  try {
    return certificatePins(readFileSync(file, 'utf8')).fingerprint;
  } catch {
    return null;
  }
};
