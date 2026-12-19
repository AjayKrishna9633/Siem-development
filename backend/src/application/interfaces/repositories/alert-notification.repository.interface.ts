import type {
  IRecordedDeliveryFailure,
  IDueAlertNotification,
} from '../../types/use-case/alert-settings.types.ts';
import type { AlertChannel } from '../../../domain/types/alert.types.ts';

// What the outbox holds for one channel since a time.
export interface IChannelDeliveryTotals {
  channel: AlertChannel;
  sent: number;
  failed: number;
  retrying: number;
  lastSentAt: Date | null;
  lastFailedAt: Date | null;
  lastError: string | null;
}

// The outbox. Claiming counts the attempt and leases the row, so a crashed sender's rows return.
export interface IAlertNotificationRepository {
  claimDue(limit: number, leaseMinutes: number): Promise<IDueAlertNotification[]>;
  markSent(id: string): Promise<void>;
  markRetry(id: string, nextAttemptAt: Date, error: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
  // Puts it back for later without using up an attempt: the notification wasn't at fault.
  // error null leaves what is recorded as it was.
  defer(id: string, nextAttemptAt: Date, error: string | null): Promise<void>;
  // Removes sent and failed rows created before the cutoff; pending rows stay. Returns how many.
  deleteSettledBefore(cutoff: Date, limit: number): Promise<number>;
  deliveryTotals(since: Date): Promise<IChannelDeliveryTotals[]>;
  recentFailures(since: Date, limit: number): Promise<IRecordedDeliveryFailure[]>;
}
