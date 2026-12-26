import { can, type IUser } from '@/features/auth';
import type { AlertStatus, IAlert } from '../types/alert.types.ts';

export const MAX_NOTE_LENGTH = 4000;

// A SIEMple rule's id is a uuid, so it goes by its name.
export const ruleLabel = (alert: IAlert): string => alert.rule.name ?? `Rule ${alert.rule.id}`;

export const alertTitle = (alert: IAlert): string => alert.rule.description ?? ruleLabel(alert);

export const STATUS_LABELS: Record<AlertStatus, string> = {
  new: 'New',
  acknowledged: 'Acknowledged',
  investigating: 'Investigating',
  resolved: 'Resolved',
  false_positive: 'False positive',
};

export const STATUS_TONE = {
  new: 'accent',
  acknowledged: 'info',
  investigating: 'warning',
  resolved: 'success',
  false_positive: 'neutral',
} as const satisfies Record<AlertStatus, string>;

const OPEN: readonly AlertStatus[] = ['new', 'acknowledged', 'investigating'];

export const isOpen = (status: AlertStatus): boolean => OPEN.includes(status);

// Mirrors the server: forward only (skips allowed); a closed alert reopens to investigating.
export const nextStatuses = (status: AlertStatus): AlertStatus[] => {
  if (!isOpen(status)) return ['investigating'];
  const later = OPEN.slice(OPEN.indexOf(status) + 1);
  return [...later, 'resolved', 'false_positive'];
};

export const statusActionLabel = (from: AlertStatus, to: AlertStatus): string => {
  if (!isOpen(from)) return 'Reopen';
  const labels: Record<AlertStatus, string> = {
    new: 'New',
    acknowledged: 'Acknowledge',
    investigating: 'Investigate',
    resolved: 'Resolve',
    false_positive: 'False positive',
  };
  return labels[to];
};

// The buttons the server would accept from this user; it checks again on every change.
export const canWork = (user: IUser | null, alert: IAlert): boolean =>
  can(user, 'alerts.triage') && (!alert.escalated || can(user, 'alerts.work_escalated'));

export const canSetStatus = (user: IUser | null, alert: IAlert, to: AlertStatus): boolean =>
  canWork(user, alert) && (to !== 'false_positive' || can(user, 'alerts.close_fp'));

export const canEscalate = (user: IUser | null, alert: IAlert): boolean =>
  can(user, 'alerts.triage') && !alert.escalated && isOpen(alert.status);
