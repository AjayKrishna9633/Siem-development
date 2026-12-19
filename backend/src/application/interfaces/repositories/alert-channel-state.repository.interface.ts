import type { AlertChannel } from '../../../domain/types/alert.types.ts';

// A channel that has been reported as not delivering.
export interface IChannelIncident {
  channel: AlertChannel;
  failingSince: Date;
  // When the other channel carried the notice; null while it still has to be sent.
  noticeSentAt: Date | null;
}

export interface IAlertChannelStateRepository {
  list(): Promise<IChannelIncident[]>;
  // False if it was already open, so two replicas can't both open it.
  open(channel: AlertChannel): Promise<boolean>;
  // Takes the right to send the notice. False if it was taken, or the incident is gone.
  claimNotice(channel: AlertChannel): Promise<boolean>;
  // Gives it back when the send failed, so the next run tries again.
  releaseNotice(channel: AlertChannel): Promise<void>;
  // Returns what was open, or null.
  close(channel: AlertChannel): Promise<IChannelIncident | null>;
}
