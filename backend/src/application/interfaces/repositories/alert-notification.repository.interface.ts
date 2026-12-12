import type { IDueAlertNotification } from '../../types/use-case/alert-settings.types.ts';

// The outbox. Claiming counts the attempt and leases the row, so a crashed sender's rows return.
export interface IAlertNotificationRepository {
  claimDue(limit: number, leaseMinutes: number): Promise<IDueAlertNotification[]>;
  markSent(id: string): Promise<void>;
  markRetry(id: string, nextAttemptAt: Date, error: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
}
