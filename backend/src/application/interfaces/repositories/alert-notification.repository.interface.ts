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
  // Waiting for a digest.
  held: number;
  lastSentAt: Date | null;
  lastFailedAt: Date | null;
  lastError: string | null;
}

// New-alert notifications to a channel that gave up recently, split by whether the alert is
// still open: only those are worth sending late.
export interface IResendableCount {
  open: number;
  closed: number;
}

// The outbox. Claiming counts the attempt and leases the row, so a crashed sender's rows return.
export interface IAlertNotificationRepository {
  // digest: take the notifications held for a digest instead of the ordinary ones.
  claimDue(limit: number, leaseMinutes: number, digest?: boolean): Promise<IDueAlertNotification[]>;
  markSent(id: string): Promise<void>;
  markSentMany(ids: readonly string[]): Promise<void>;
  markRetry(id: string, nextAttemptAt: Date, error: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
  // Puts it back for later without using up an attempt: the notification wasn't at fault.
  // error null leaves what is recorded as it was.
  defer(id: string, nextAttemptAt: Date, error: string | null): Promise<void>;
  // Removes sent and failed rows created before the cutoff; pending rows stay. Returns how many.
  deleteSettledBefore(cutoff: Date, limit: number): Promise<number>;
  countResendable(channel: AlertChannel, since: Date): Promise<IResendableCount>;
  // Puts the newest `limit` failed new-alert notices for still-open alerts back to pending, due one
  // second apart in the order the alerts were raised, marked as sent late. One statement, so a
  // second call finds nothing left. Returns how many.
  requeueFailed(channel: AlertChannel, since: Date, limit: number): Promise<number>;
  deliveryTotals(since: Date): Promise<IChannelDeliveryTotals[]>;
  recentFailures(since: Date, limit: number): Promise<IRecordedDeliveryFailure[]>;
}
