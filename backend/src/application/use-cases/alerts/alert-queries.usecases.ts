import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { IAlertRepository } from '../../interfaces/repositories/alert.repository.interface.ts';
import type { IUserRepository } from '../../interfaces/repositories/user.repository.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type {
  IAlertAssignee,
  IAlertDetail,
  IAlertEventPage,
  IAlertHistoryEntry,
  IAlertPage,
  IAlertSummary,
} from '../../types/use-case/alert.types.ts';
import type {
  IAlertIdInput,
  IListAlertEventsInput,
  IListAlertsInput,
} from '../../dtos/alerts/request/alert-request.dto.ts';
import type {
  IGetAlertHistoryUseCase,
  IGetAlertSummaryUseCase,
  IGetAlertUseCase,
  IListAlertAssigneesUseCase,
  IListAlertEventsUseCase,
  IListAlertsUseCase,
} from '../../interfaces/use-cases/alerts.interface.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { UserStatus } from '../../../domain/enums/UserStatus.ts';
import { ALERT_LIMITS, OPEN_ALERT_STATUSES } from '../../../domain/constants/alerts.ts';
import { hasPermission } from '../../../domain/policies/permissions.policy.ts';
import { assertPermission } from '../shared/access.ts';
import { decodeEventCursor, encodeEventCursor } from '../events/event-paging.ts';
import { decodeAlertCursor, encodeAlertCursor, resolveAlertRange } from './alert-paging.ts';
import { loadAlert } from './alert-access.ts';

const eventPage = async (
  alerts: IAlertRepository,
  alertId: string,
  limit: number,
  rawCursor?: string,
): Promise<IAlertEventPage> => {
  const cursor = rawCursor ? decodeEventCursor(rawCursor) : null;
  const rows = await alerts.findEvents(
    alertId,
    cursor ? { eventTime: cursor.eventTime, id: cursor.id } : null,
    limit + 1,
  );
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > limit && last
        ? encodeEventCursor({ eventTime: last.eventTime, id: last.eventId })
        : null,
  };
};

// Open alerts by default, newest activity first. Reading alerts isn't audited, like events.
@injectable()
export class ListAlertsUseCase implements IListAlertsUseCase {
  constructor(
    @inject(TYPES.AlertRepository) private readonly _alerts: IAlertRepository,
    @inject(TYPES.Clock) private readonly _clock: IClock,
  ) {}

  async execute(input: IListAlertsInput): Promise<IAlertPage> {
    assertPermission(input.actor, Permission.ALERTS_VIEW);
    const { query } = input;
    const { from, to } = resolveAlertRange(query, this._clock.now());
    const cursor = input.cursor ? decodeAlertCursor(input.cursor) : null;
    const rows = await this._alerts.findPage(
      {
        statuses: query.status?.length ? query.status : [...OPEN_ALERT_STATUSES],
        severities: query.severity ?? [],
        agentId: query.agentId,
        assigneeId: query.mine ? input.actor.userId : query.assigneeId,
        unassigned: query.unassigned,
        escalated: query.escalated,
        from,
        to,
      },
      cursor,
      input.limit + 1,
    );
    const items = rows.slice(0, input.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > input.limit && last
          ? encodeAlertCursor({ lastSeen: last.lastSeen, id: last.id })
          : null,
    };
  }
}

@injectable()
export class GetAlertSummaryUseCase implements IGetAlertSummaryUseCase {
  constructor(@inject(TYPES.AlertRepository) private readonly _alerts: IAlertRepository) {}

  execute(input: { actor: IActor }): Promise<IAlertSummary> {
    assertPermission(input.actor, Permission.ALERTS_VIEW);
    return this._alerts.summary(input.actor.userId);
  }
}

@injectable()
export class GetAlertUseCase implements IGetAlertUseCase {
  constructor(@inject(TYPES.AlertRepository) private readonly _alerts: IAlertRepository) {}

  async execute(input: IAlertIdInput): Promise<IAlertDetail> {
    assertPermission(input.actor, Permission.ALERTS_VIEW);
    const alert = await loadAlert(this._alerts, input.id);
    const [notes, events] = await Promise.all([
      this._alerts.findNotes(alert.id),
      eventPage(this._alerts, alert.id, ALERT_LIMITS.DEFAULT_EVENT_PAGE_SIZE),
    ]);
    return { alert, notes, events };
  }
}

@injectable()
export class ListAlertEventsUseCase implements IListAlertEventsUseCase {
  constructor(@inject(TYPES.AlertRepository) private readonly _alerts: IAlertRepository) {}

  async execute(input: IListAlertEventsInput): Promise<IAlertEventPage> {
    assertPermission(input.actor, Permission.ALERTS_VIEW);
    const alert = await loadAlert(this._alerts, input.id);
    return eventPage(this._alerts, alert.id, input.limit, input.cursor);
  }
}

// Only this alert's audit entries, so analysts don't need audit.view.
@injectable()
export class GetAlertHistoryUseCase implements IGetAlertHistoryUseCase {
  constructor(@inject(TYPES.AlertRepository) private readonly _alerts: IAlertRepository) {}

  async execute(input: IAlertIdInput): Promise<IAlertHistoryEntry[]> {
    assertPermission(input.actor, Permission.ALERTS_VIEW);
    const alert = await loadAlert(this._alerts, input.id);
    return this._alerts.findHistory(alert.id, ALERT_LIMITS.MAX_HISTORY_ENTRIES);
  }
}

@injectable()
export class ListAlertAssigneesUseCase implements IListAlertAssigneesUseCase {
  constructor(@inject(TYPES.UserRepository) private readonly _users: IUserRepository) {}

  async execute(input: { actor: IActor }): Promise<IAlertAssignee[]> {
    assertPermission(input.actor, Permission.ALERTS_TRIAGE);
    const users = await this._users.findAll();
    return users
      .filter(
        (u) => u.status === UserStatus.ACTIVE && hasPermission(u.role, Permission.ALERTS_TRIAGE),
      )
      .map((u) => ({
        id: u.id,
        name: u.displayName,
        role: u.role,
        canWorkEscalated: hasPermission(u.role, Permission.ALERTS_WORK_ESCALATED),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
