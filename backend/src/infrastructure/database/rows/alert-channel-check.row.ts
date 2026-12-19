export interface IChannelCheckRow {
  channel: string;
  ok: boolean;
  error: string | null;
  checked_at: Date;
}
