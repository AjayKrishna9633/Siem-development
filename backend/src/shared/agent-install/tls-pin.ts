import { X509Certificate, createHash } from 'node:crypto';
import { quoteBash, quotePowerShell } from './shell-quote.ts';
import type { IOneLinerTls } from './agent-install.types.ts';

// The enrollment service uses its own self-signed certificate, so nothing can vouch for it the
// usual way. Instead the copyable commands pin it: curl to the hash of its public key, Windows
// PowerShell (which has no pinning option) to the hash of the certificate itself.

export interface ICertificatePins {
  // base64 SHA-256 of the SubjectPublicKeyInfo, as curl's --pinnedpubkey expects.
  publicKeySha256: string;
  // Upper-case hex SHA-256 of the whole certificate (DER).
  certificateSha256: string;
  // The same, as browsers show it: AA:BB:...
  fingerprint: string;
}

export const certificatePins = (certificatePem: string): ICertificatePins => {
  const certificate = new X509Certificate(certificatePem);
  const spki = certificate.publicKey.export({ type: 'spki', format: 'der' });
  return {
    publicKeySha256: createHash('sha256').update(spki).digest('base64'),
    certificateSha256: createHash('sha256').update(certificate.raw).digest('hex').toUpperCase(),
    fingerprint: certificate.fingerprint256,
  };
};

// --insecure only skips the CA check, which a self-signed certificate can't pass; curl still
// refuses the connection unless the server's key matches the pin.
export const pinnedOneLinerTls = (pins: ICertificatePins): IOneLinerTls => ({
  curlArgs: ['--insecure', `--pinnedpubkey ${quoteBash(`sha256//${pins.publicKeySha256}`)}`],
  powershellPrelude: [
    '[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12',
    "[Net.ServicePointManager]::ServerCertificateValidationCallback = { param($s, $c) [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($c.GetRawCertData())).Replace('-', '') -eq " +
      `${quotePowerShell(pins.certificateSha256)} }`,
  ],
});
