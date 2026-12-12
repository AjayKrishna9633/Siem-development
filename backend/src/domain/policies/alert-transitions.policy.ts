import { AlertStatus } from '../enums/AlertStatus.ts';
import { Permission } from '../enums/Permission.ts';
import { CLOSED_ALERT_STATUSES, OPEN_ALERT_STATUSES } from '../constants/alerts.ts';

const OPEN_RANK: Readonly<Partial<Record<AlertStatus, number>>> = {
  [AlertStatus.NEW]: 0,
  [AlertStatus.ACKNOWLEDGED]: 1,
  [AlertStatus.INVESTIGATING]: 2,
};

export const isOpenStatus = (status: AlertStatus): boolean => OPEN_ALERT_STATUSES.includes(status);
export const isClosedStatus = (status: AlertStatus): boolean =>
  CLOSED_ALERT_STATUSES.includes(status);

// Forward only (skips allowed); reopen only to investigating.
export const canTransition = (from: AlertStatus, to: AlertStatus): boolean => {
  if (from === to) return false;
  if (isClosedStatus(from)) return to === AlertStatus.INVESTIGATING;
  if (isClosedStatus(to)) return true;
  const fromRank = OPEN_RANK[from];
  const toRank = OPEN_RANK[to];
  return fromRank !== undefined && toRank !== undefined && toRank > fromRank;
};

export type AlertAction =
  | { kind: 'status'; to: AlertStatus }
  | { kind: 'assign' }
  | { kind: 'note' }
  | { kind: 'escalate' };

// Tier 1 may escalate, but working an escalated alert needs alerts.work_escalated.
export const requiredAlertPermissions = (action: AlertAction, escalated: boolean): Permission[] => {
  const needed: Permission[] = [Permission.ALERTS_TRIAGE];
  if (action.kind === 'status' && action.to === AlertStatus.FALSE_POSITIVE) {
    needed.push(Permission.ALERTS_CLOSE_FALSE_POSITIVE);
  }
  if (escalated && action.kind !== 'escalate') needed.push(Permission.ALERTS_WORK_ESCALATED);
  return needed;
};
