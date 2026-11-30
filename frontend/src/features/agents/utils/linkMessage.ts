import { formatDistanceStrict } from 'date-fns';
import type { ICreatedEnrollmentLink } from '../types/agent.types.ts';

export const formatLocal = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const formatRelative = (iso: string, now: Date): string =>
  formatDistanceStrict(new Date(iso), now, { addSuffix: true });

// The browser warns about the enrollment page's own certificate; this says why, and what the
// fingerprint should be, so the person can check it instead of clicking through blindly.
export const certificateWarning = (fingerprint: string): string =>
  "Your browser will warn that the connection isn't private: SIEMple's enrollment page uses its " +
  `own certificate. Check that the certificate's SHA-256 fingerprint is ${fingerprint}, then continue.`;

// A short, ready-to-send text for whoever installs the agent.
export const buildLinkMessage = (link: ICreatedEnrollmentLink, now: Date): string =>
  [
    `Install the SIEMple agent on ${link.name}:`,
    link.url,
    '',
    "Open this link on the computer you're installing the agent on. It works for one install and " +
      `expires ${formatLocal(link.expiresAt)} (${formatRelative(link.expiresAt, now)}).`,
    ...(link.certificateFingerprint ? ['', certificateWarning(link.certificateFingerprint)] : []),
  ].join('\n');
