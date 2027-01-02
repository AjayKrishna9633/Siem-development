import type { AuditCategory, AuditOutcome, AuditRange } from '../types/audit.types.ts';

export const ACTION_LABELS: Readonly<Record<string, string>> = {
  'auth.login.success': 'Signed in',
  'auth.login.failure': 'Failed sign-in',
  'auth.logout': 'Signed out',
  'auth.password.change': 'Changed password',
  'auth.password.reset_request': 'Requested a password reset',
  'auth.password.reset': 'Reset password',
  'auth.account.locked': 'Account locked',
  'auth.setup_token.used': 'Used the setup token',
  'access.denied': 'Access denied',
  'user.update': 'Updated a user',
  'user.role.change': 'Changed a role',
  'user.disable': 'Disabled a user',
  'user.enable': 'Enabled a user',
  'user.invite.create': 'Invited a user',
  'user.invite.resend': 'Resent an invitation',
  'user.invite.revoke': 'Revoked an invitation',
  'user.invite.accept': 'Accepted an invitation',
  'system.setup.completed': 'Completed initial setup',
  'system.settings.changed': 'Changed system settings',
  'system.settings.email_test': 'Sent a test email',
  'audit.export': 'Exported the audit log',
  'agent.enroll_command.generated': 'Generated an agent enroll command',
  'agent.enrollment_link.created': 'Created an agent enrollment link',
  'agent.enrollment_link.revoked': 'Revoked an agent enrollment link',
  'agent.enrollment_link.reissued': 'Reissued an agent enrollment link',
  'agent.enrollment_link.connected': 'Agent connected through its enrollment link',
  'agent.enrollment_link.expired': 'Agent enrollment link expired',
  'agent.collection_baseline.applied': 'Updated what agents collect and watch (SIEMple baseline)',
  'agent.fim_scan.requested': 'Started a file integrity scan on an agent',
  'agent.fim_settings.changed': 'Changed the file integrity paths agents watch or ignore',
  'agent.removed': 'Removed an agent',
  'agent.enroll.page_opened': 'Enrollment page opened',
  'agent.enroll.script_downloaded': 'Agent install script downloaded',
  'agent.enroll.refused_unknown': 'Enrollment link refused: unknown or revoked',
  'agent.enroll.refused_expired': 'Enrollment link refused: expired',
  'agent.enroll.refused_already_downloaded': 'Enrollment link refused: script already downloaded',
  'agent.enroll.refused_connected': 'Enrollment link refused: agent already connected',
  'agent.enroll.bad_request': 'Enrollment request refused: invalid options',
  'agent.enroll.unavailable': 'Enrollment service could not serve a link',
  'agent.enroll.rate_limited': 'Enrollment requests rate-limited',
  'alert.status.changed': 'Changed an alert status',
  'alert.assigned': 'Changed an alert assignee',
  'alert.escalated': 'Escalated an alert',
  'alert.note.added': 'Added a note to an alert',
  'alert.settings.changed': 'Changed alert settings',
  'alert.settings.notification_test': 'Sent a test alert notification',
  'alert.settings.telegram_chat_lookup': 'Looked up Telegram chats for the alert settings',
  'alert.settings.telegram_token_check': 'Checked the Telegram bot token',
  'alert.settings.notifications_resent': 'Re-sent missed alert notifications',
  'rule.created': 'Created a detection rule',
  'rule.updated': 'Changed a detection rule',
  'rule.enabled': 'Turned on a detection rule',
  'rule.disabled': 'Turned off a detection rule',
  'rule.archived': 'Archived a detection rule',
  'hunt.saved': 'Saved a hunt',
  'hunt.updated': 'Changed a saved hunt',
  'hunt.unshared': 'Stopped sharing a hunt',
  'hunt.deleted': 'Deleted a saved hunt',
};

const sentenceCase = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const humanize = (value: string): string =>
  sentenceCase(value.replace(/[._]+/g, ' ').trim());

const SETTINGS_SECTION_LABELS: Readonly<Record<string, string>> = {
  email: 'Changed email settings',
};

export const actionLabel = (action: string, metadata?: unknown): string => {
  if (action === 'system.settings.changed' && metadata && typeof metadata === 'object') {
    const section = (metadata as { section?: unknown }).section;
    if (typeof section === 'string' && SETTINGS_SECTION_LABELS[section]) {
      return SETTINGS_SECTION_LABELS[section];
    }
  }
  return ACTION_LABELS[action] ?? humanize(action);
};

export const CHANGED_FIELD_BY_ACTION: Readonly<Record<string, string>> = {
  'user.role.change': 'Role',
};

export const CATEGORY_LABELS: Readonly<Record<AuditCategory, string>> = {
  auth: 'Authentication',
  user: 'Users',
  system: 'System',
  agent: 'Agents',
  rule: 'Rules',
  alert: 'Alerts',
};

export const CATEGORY_OPTIONS = (Object.keys(CATEGORY_LABELS) as AuditCategory[]).map((value) => ({
  value,
  label: CATEGORY_LABELS[value],
}));

export const OUTCOME_LABELS: Readonly<Record<AuditOutcome, string>> = {
  success: 'Success',
  failure: 'Failure',
  denied: 'Denied',
};

export const OUTCOME_OPTIONS = (Object.keys(OUTCOME_LABELS) as AuditOutcome[]).map((value) => ({
  value,
  label: OUTCOME_LABELS[value],
}));

export const RANGE_OPTIONS: readonly AuditRange[] = ['24h', '7d', '30d', 'custom'];

export const RANGE_LABELS: Readonly<Record<AuditRange, string>> = {
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  custom: 'Custom range',
};
