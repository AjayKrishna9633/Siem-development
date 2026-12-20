export interface IChannelStateRow {
  channel: string;
  failing_since: Date;
  notice_sent_at: Date | null;
}
