import type { AlertChannel } from '../../../domain/types/alert.types.ts';

export interface IChannelCheck {
  channel: AlertChannel;
  ok: boolean;
  // Scrubbed: never holds the bot token.
  error: string | null;
  checkedAt: Date;
}

// How test notifications went, so the delivery status can see a channel work again.
export interface IAlertChannelCheckRepository {
  record(checks: readonly Omit<IChannelCheck, 'checkedAt'>[]): Promise<void>;
  // The newest check of each channel since a time.
  latestSince(since: Date): Promise<IChannelCheck[]>;
  deleteBefore(cutoff: Date): Promise<number>;
}
