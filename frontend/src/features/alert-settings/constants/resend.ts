export const RESEND_TITLE = 'Re-send missed alerts';
export const RESEND_CONFIRM = 'Send them now';
export const RESEND_NEEDS_TEST = 'Send a test notification first: the channel is still failing.';
export const RESEND_FAILED = 'The missed alerts could not be queued.';

export const resendLabel = (willSend: number, open: number): string =>
  open > willSend
    ? `Re-send the newest ${willSend} of ${open} missed alerts`
    : `Re-send ${open} missed ${open === 1 ? 'alert' : 'alerts'}`;

export const resendBody = (channel: string, willSend: number, closed: number): string =>
  `Up to ${willSend} new-alert ${willSend === 1 ? 'message' : 'messages'} that failed in the last 24 hours will be sent to ${channel} now, oldest first, marked as sent late.` +
  (closed > 0
    ? ` ${closed} for ${closed === 1 ? 'an alert that is' : 'alerts that are'} no longer open will be skipped.`
    : '');

export const resendDone = (channel: string, queued: number): string =>
  queued === 0
    ? 'Nothing was left to re-send.'
    : `${queued} missed ${queued === 1 ? 'alert' : 'alerts'} queued for ${channel}.`;
