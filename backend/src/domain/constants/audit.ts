import { AuditAction } from '../enums/AuditAction.ts';
import { AuditCategory } from '../enums/AuditCategory.ts';
import type { IAuditActor } from '../types/audit.types.ts';

export const SYSTEM_ACTOR: Readonly<IAuditActor> = { userId: null, username: 'system', role: null };

export const AUDIT_CATEGORY_BY_ACTION: Readonly<Record<AuditAction, AuditCategory>> = {
  [AuditAction.SETUP_TOKEN_USED]: AuditCategory.AUTH,
  [AuditAction.SETUP_COMPLETED]: AuditCategory.SYSTEM,
  [AuditAction.LOGIN_SUCCEEDED]: AuditCategory.AUTH,
  [AuditAction.LOGIN_FAILED]: AuditCategory.AUTH,
  [AuditAction.LOGGED_OUT]: AuditCategory.AUTH,
  [AuditAction.USER_ROLE_CHANGED]: AuditCategory.USER,
  [AuditAction.USER_DISABLED]: AuditCategory.USER,
  [AuditAction.USER_ENABLED]: AuditCategory.USER,
  [AuditAction.INVITE_CREATED]: AuditCategory.USER,
  [AuditAction.INVITE_RESENT]: AuditCategory.USER,
  [AuditAction.INVITE_REVOKED]: AuditCategory.USER,
  [AuditAction.INVITE_ACCEPTED]: AuditCategory.USER,
  [AuditAction.PASSWORD_RESET_REQUESTED]: AuditCategory.AUTH,
  [AuditAction.PASSWORD_RESET_COMPLETED]: AuditCategory.AUTH,
  [AuditAction.PASSWORD_CHANGED]: AuditCategory.AUTH,
  [AuditAction.ACCOUNT_LOCKED]: AuditCategory.AUTH,
  [AuditAction.ACCESS_DENIED]: AuditCategory.AUTH,
  [AuditAction.USER_UPDATED]: AuditCategory.USER,
  [AuditAction.AUDIT_EXPORTED]: AuditCategory.SYSTEM,
  [AuditAction.AGENT_ENROLL_COMMAND_GENERATED]: AuditCategory.AGENT,
  [AuditAction.AGENT_ENROLLMENT_LINK_CREATED]: AuditCategory.AGENT,
  [AuditAction.AGENT_ENROLLMENT_LINK_REVOKED]: AuditCategory.AGENT,
  [AuditAction.AGENT_ENROLLMENT_LINK_REISSUED]: AuditCategory.AGENT,
  [AuditAction.AGENT_ENROLLMENT_LINK_CONNECTED]: AuditCategory.AGENT,
  [AuditAction.AGENT_ENROLLMENT_LINK_EXPIRED]: AuditCategory.AGENT,
  [AuditAction.AGENT_COLLECTION_BASELINE_APPLIED]: AuditCategory.AGENT,
  [AuditAction.AGENT_FIM_SCAN_REQUESTED]: AuditCategory.AGENT,
  [AuditAction.AGENT_FIM_SETTINGS_CHANGED]: AuditCategory.AGENT,
  [AuditAction.AGENT_REMOVED]: AuditCategory.AGENT,
  [AuditAction.ENROLL_PAGE_OPENED]: AuditCategory.AGENT,
  [AuditAction.ENROLL_SCRIPT_DOWNLOADED]: AuditCategory.AGENT,
  [AuditAction.ENROLL_REFUSED_UNKNOWN]: AuditCategory.AGENT,
  [AuditAction.ENROLL_REFUSED_EXPIRED]: AuditCategory.AGENT,
  [AuditAction.ENROLL_REFUSED_ALREADY_DOWNLOADED]: AuditCategory.AGENT,
  [AuditAction.ENROLL_REFUSED_CONNECTED]: AuditCategory.AGENT,
  [AuditAction.ENROLL_BAD_REQUEST]: AuditCategory.AGENT,
  [AuditAction.ENROLL_UNAVAILABLE]: AuditCategory.AGENT,
  [AuditAction.ENROLL_RATE_LIMITED]: AuditCategory.AGENT,
  [AuditAction.SYSTEM_SETTINGS_CHANGED]: AuditCategory.SYSTEM,
  [AuditAction.EMAIL_TEST_SENT]: AuditCategory.SYSTEM,
  [AuditAction.ALERT_STATUS_CHANGED]: AuditCategory.ALERT,
  [AuditAction.ALERT_ASSIGNED]: AuditCategory.ALERT,
  [AuditAction.ALERT_ESCALATED]: AuditCategory.ALERT,
  [AuditAction.ALERT_NOTE_ADDED]: AuditCategory.ALERT,
  [AuditAction.ALERT_SETTINGS_CHANGED]: AuditCategory.ALERT,
  [AuditAction.ALERT_NOTIFICATION_TEST]: AuditCategory.ALERT,
  [AuditAction.ALERT_TELEGRAM_CHAT_LOOKUP]: AuditCategory.ALERT,
  [AuditAction.ALERT_TELEGRAM_TOKEN_CHECK]: AuditCategory.ALERT,
  [AuditAction.ALERT_NOTIFICATIONS_RESENT]: AuditCategory.ALERT,
};

export const AUDIT_QUERY_LIMITS = {
  MAX_RANGE_DAYS: 90,
  DEFAULT_RANGE_DAYS: 7,
  DEFAULT_PAGE_SIZE: 50,
  MAX_PAGE_SIZE: 200,
  EXPORT_MAX_ROWS: 100_000,
  EXPORT_BATCH_SIZE: 1_000,
} as const;

export const REDACTED = '[REDACTED]';
