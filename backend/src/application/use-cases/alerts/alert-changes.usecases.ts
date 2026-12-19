import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertRepository } from '../../interfaces/repositories/alert.repository.interface.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { IUserRepository } from '../../interfaces/repositories/user.repository.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type { IAlert, IAlertNote } from '../../types/use-case/alert.types.ts';
import type {
  IAddAlertNoteInput,
  IAssignAlertInput,
  IChangeAlertStatusInput,
  IEscalateAlertInput,
} from '../../dtos/alerts/request/alert-request.dto.ts';
import type {
  IAddAlertNoteUseCase,
  IAssignAlertUseCase,
  IChangeAlertStatusUseCase,
  IEscalateAlertUseCase,
} from '../../interfaces/use-cases/alerts.interface.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { UserStatus } from '../../../domain/enums/UserStatus.ts';
import { AuditAction, AuditTargetType } from '../../../domain/enums/AuditAction.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { ALERT_LIMITS } from '../../../domain/constants/alerts.ts';
import { hasPermission } from '../../../domain/policies/permissions.policy.ts';
import {
  canTransition,
  isClosedStatus,
} from '../../../domain/policies/alert-transitions.policy.ts';
import { statusChangeEvent } from '../../../domain/policies/alert-notification.policy.ts';
import { planLifecycleNotice } from './alert-lifecycle-notice.ts';
import type { AuditMetadata } from '../../../domain/types/audit.types.ts';
import { assertPermission } from '../shared/access.ts';
import {
  alertChangedElsewhere,
  alertLabel,
  alertNotFound,
  assertAlertAction,
  assertVersion,
  loadAlert,
} from './alert-access.ts';

const auditFor = (
  audit: IAuditService,
  action: AuditAction,
  alert: IAlert,
  metadata: AuditMetadata,
) =>
  audit.prepare({
    action,
    targetType: AuditTargetType.ALERT,
    targetId: alert.id,
    targetLabel: alertLabel(alert),
    metadata,
  });

@injectable()
export class ChangeAlertStatusUseCase implements IChangeAlertStatusUseCase {
  constructor(
    @inject(TYPES.AlertRepository) private readonly _alerts: IAlertRepository,
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.UserRepository) private readonly _users: IUserRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute(input: IChangeAlertStatusInput): Promise<IAlert> {
    assertPermission(input.actor, Permission.ALERTS_TRIAGE);
    const alert = await loadAlert(this._alerts, input.id);
    assertAlertAction(input.actor, { kind: 'status', to: input.status }, alert.escalated);
    assertVersion(alert, input.version);
    if (!canTransition(alert.status, input.status)) {
      throw new AppError(
        AppErrorCode.ALERT_TRANSITION_NOT_ALLOWED,
        ErrorMessage.ALERT_TRANSITION_NOT_ALLOWED,
      );
    }
    const notice = await planLifecycleNotice(
      { settings: this._settings, users: this._users },
      statusChangeEvent(alert.status, input.status),
      alert,
      input.actor,
      { status: input.status },
    );
    const saved = await this._alerts.update(
      alert.id,
      input.version,
      { status: input.status },
      (after) =>
        auditFor(this._audit, AuditAction.ALERT_STATUS_CHANGED, after, {
          before: { status: alert.status },
          after: { status: after.status },
          version: after.version,
        }),
      notice,
    );
    if (!saved) throw alertChangedElsewhere();
    return saved;
  }
}

@injectable()
export class AssignAlertUseCase implements IAssignAlertUseCase {
  constructor(
    @inject(TYPES.AlertRepository) private readonly _alerts: IAlertRepository,
    @inject(TYPES.UserRepository) private readonly _users: IUserRepository,
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute(input: IAssignAlertInput): Promise<IAlert> {
    assertPermission(input.actor, Permission.ALERTS_TRIAGE);
    const alert = await loadAlert(this._alerts, input.id);
    assertAlertAction(input.actor, { kind: 'assign' }, alert.escalated);
    assertVersion(alert, input.version);
    if ((alert.assignee?.id ?? null) === input.assigneeId) return alert;

    let assigneeName: string | null = null;
    if (input.assigneeId !== null) {
      const user = await this._users.findById(input.assigneeId);
      const needed = alert.escalated ? Permission.ALERTS_WORK_ESCALATED : Permission.ALERTS_TRIAGE;
      if (!user || user.status !== UserStatus.ACTIVE || !hasPermission(user.role, needed)) {
        throw new AppError(
          AppErrorCode.ALERT_ASSIGNEE_INVALID,
          ErrorMessage.ALERT_ASSIGNEE_INVALID,
        );
      }
      assigneeName = user.displayName;
    }

    // Taking someone off an alert isn't announced.
    const notice = await planLifecycleNotice(
      { settings: this._settings, users: this._users },
      input.assigneeId === null ? null : 'assigned',
      alert,
      input.actor,
      { assigneeName },
    );
    const saved = await this._alerts.update(
      alert.id,
      input.version,
      { assigneeId: input.assigneeId },
      (after) =>
        auditFor(this._audit, AuditAction.ALERT_ASSIGNED, after, {
          before: {
            assigneeId: alert.assignee?.id ?? null,
            assigneeName: alert.assignee?.name ?? null,
          },
          after: { assigneeId: input.assigneeId, assigneeName },
          version: after.version,
        }),
      notice,
    );
    if (!saved) throw alertChangedElsewhere();
    return saved;
  }
}

// One-way for now; only open alerts.
@injectable()
export class EscalateAlertUseCase implements IEscalateAlertUseCase {
  constructor(
    @inject(TYPES.AlertRepository) private readonly _alerts: IAlertRepository,
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.UserRepository) private readonly _users: IUserRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute(input: IEscalateAlertInput): Promise<IAlert> {
    assertPermission(input.actor, Permission.ALERTS_TRIAGE);
    const alert = await loadAlert(this._alerts, input.id);
    assertAlertAction(input.actor, { kind: 'escalate' }, alert.escalated);
    assertVersion(alert, input.version);
    if (alert.escalated) {
      throw new AppError(
        AppErrorCode.ALERT_ALREADY_ESCALATED,
        ErrorMessage.ALERT_ALREADY_ESCALATED,
      );
    }
    if (isClosedStatus(alert.status)) {
      throw new AppError(AppErrorCode.ALERT_NOT_OPEN, ErrorMessage.ALERT_NOT_OPEN);
    }
    const notice = await planLifecycleNotice(
      { settings: this._settings, users: this._users },
      'escalated',
      alert,
      input.actor,
    );
    const saved = await this._alerts.update(
      alert.id,
      input.version,
      { escalated: true },
      (after) =>
        auditFor(this._audit, AuditAction.ALERT_ESCALATED, after, {
          before: { escalated: false },
          after: { escalated: true },
          status: after.status,
          version: after.version,
        }),
      notice,
    );
    if (!saved) throw alertChangedElsewhere();
    return saved;
  }
}

// Notes don't carry a version: they never conflict with each other.
@injectable()
export class AddAlertNoteUseCase implements IAddAlertNoteUseCase {
  constructor(
    @inject(TYPES.AlertRepository) private readonly _alerts: IAlertRepository,
    @inject(TYPES.UserRepository) private readonly _users: IUserRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute(input: IAddAlertNoteInput): Promise<IAlertNote> {
    assertPermission(input.actor, Permission.ALERTS_TRIAGE);
    const alert = await loadAlert(this._alerts, input.id);
    assertAlertAction(input.actor, { kind: 'note' }, alert.escalated);
    const author = await this._users.findById(input.actor.userId);
    if (!author) throw new AppError(AppErrorCode.UNAUTHORIZED, ErrorMessage.UNAUTHORIZED);

    const note = await this._alerts.addNote(
      alert.id,
      { authorId: author.id, authorName: author.displayName, body: input.body },
      (state) => {
        // Rechecked under lock: the alert may have been escalated meanwhile.
        assertAlertAction(input.actor, { kind: 'note' }, state.escalated);
        if (state.noteCount >= ALERT_LIMITS.MAX_NOTES_PER_ALERT) {
          throw new AppError(AppErrorCode.ALERT_NOTE_LIMIT, ErrorMessage.ALERT_NOTE_LIMIT);
        }
      },
      (saved) =>
        auditFor(this._audit, AuditAction.ALERT_NOTE_ADDED, alert, {
          noteId: saved.id,
          length: saved.body.length,
        }),
    );
    if (!note) throw alertNotFound();
    return note;
  }
}
