import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IAlertFilter } from '../../types/use-case/alert.types.ts';
import type { IAlertFilterQuery } from '../../dtos/alerts/request/alert-request.dto.ts';
import { OPEN_ALERT_STATUSES } from '../../../domain/constants/alerts.ts';
import { resolveAlertRange } from './alert-paging.ts';

// Shared by the list and the counts, so both see the same alerts. Open alerts by default.
export const alertFilter = (query: IAlertFilterQuery, actor: IActor, now: Date): IAlertFilter => ({
  statuses: query.status?.length ? query.status : [...OPEN_ALERT_STATUSES],
  severities: query.severity ?? [],
  agentId: query.agentId,
  ruleRef: query.rule,
  assigneeId: query.mine ? actor.userId : query.assigneeId,
  unassigned: query.unassigned,
  escalated: query.escalated,
  ...resolveAlertRange(query, now),
});
