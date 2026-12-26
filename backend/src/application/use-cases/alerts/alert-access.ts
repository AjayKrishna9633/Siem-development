import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IAlert } from '../../types/use-case/alert.types.ts';
import type { IAlertRepository } from '../../interfaces/repositories/alert.repository.interface.ts';
import { alertRuleLabel, alertScope } from '../../../domain/policies/alert-label.policy.ts';
import { requiredAlertPermissions } from '../../../domain/policies/alert-transitions.policy.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { assertPermission } from '../shared/access.ts';
import type { AlertAction } from '../../../domain/types/alert.types.ts';

export const alertNotFound = () =>
  new AppError(AppErrorCode.ALERT_NOT_FOUND, ErrorMessage.ALERT_NOT_FOUND);

export const alertChangedElsewhere = () =>
  new AppError(AppErrorCode.ALERT_CHANGED_ELSEWHERE, ErrorMessage.ALERT_CHANGED_ELSEWHERE);

export const loadAlert = async (alerts: IAlertRepository, id: string): Promise<IAlert> => {
  const alert = await alerts.findById(id);
  if (!alert) throw alertNotFound();
  return alert;
};

export const assertAlertAction = (actor: IActor, action: AlertAction, escalated: boolean): void => {
  for (const permission of requiredAlertPermissions(action, escalated)) {
    assertPermission(actor, permission);
  }
};

// Checked before the action's own rules: a stale screen shouldn't get a misleading reason.
export const assertVersion = (alert: IAlert, version: number): void => {
  if (alert.version !== version) throw alertChangedElsewhere();
};

export const alertLabel = (alert: IAlert): string =>
  `${alertRuleLabel(alert)} ${alertScope(alert)}`;
