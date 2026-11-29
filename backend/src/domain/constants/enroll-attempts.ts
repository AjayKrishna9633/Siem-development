import { AuditAction } from '../enums/AuditAction.ts';
import { AuditOutcome } from '../enums/AuditOutcome.ts';

// What the enrollment service may record, with the one outcome each has and whether it names a
// pending agent. The database function enroll_record_attempt() enforces the same list.
export const ENROLL_ATTEMPTS = {
  [AuditAction.ENROLL_PAGE_OPENED]: { outcome: AuditOutcome.SUCCESS, withAgent: true },
  [AuditAction.ENROLL_SCRIPT_DOWNLOADED]: { outcome: AuditOutcome.SUCCESS, withAgent: true },
  [AuditAction.ENROLL_REFUSED_UNKNOWN]: { outcome: AuditOutcome.FAILURE, withAgent: false },
  [AuditAction.ENROLL_REFUSED_EXPIRED]: { outcome: AuditOutcome.FAILURE, withAgent: true },
  [AuditAction.ENROLL_REFUSED_ALREADY_DOWNLOADED]: {
    outcome: AuditOutcome.FAILURE,
    withAgent: true,
  },
  [AuditAction.ENROLL_REFUSED_CONNECTED]: { outcome: AuditOutcome.FAILURE, withAgent: true },
  [AuditAction.ENROLL_BAD_REQUEST]: { outcome: AuditOutcome.FAILURE, withAgent: false },
  [AuditAction.ENROLL_UNAVAILABLE]: { outcome: AuditOutcome.FAILURE, withAgent: false },
  [AuditAction.ENROLL_RATE_LIMITED]: { outcome: AuditOutcome.DENIED, withAgent: false },
} as const;

export type EnrollAttemptAction = keyof typeof ENROLL_ATTEMPTS;
