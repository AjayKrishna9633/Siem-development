import { injectable, inject } from 'inversify';
import { EVENT_QUERY_LIMITS } from '../../../domain/constants/events.ts';
import { HUNT_LIMITS } from '../../../domain/constants/hunts.ts';
import TYPES from '../../../domain/constants/types.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { RuleSource } from '../../../domain/enums/DetectionRule.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { conditionProblems } from '../../../domain/policies/rule-conditions.policy.ts';
import type { IHuntRepository } from '../../interfaces/repositories/hunt.repository.interface.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { ISearchHuntUseCase } from '../../interfaces/use-cases/hunts.interface.ts';
import type { IEventPage } from '../../types/use-case/event.types.ts';
import type { ISearchHuntInput } from '../../types/use-case/hunt.types.ts';
import { decodeEventCursor, toEventPage } from '../events/event-paging.ts';
import { assertPermission } from '../shared/access.ts';
import { resolveTimeRange } from '../shared/time-range.ts';

const DAY_MS = 86_400_000;

// Every stored event that matches the conditions, also those a rule skips because they have no
// value to group by. Not audited, like viewing events: it changes nothing.
@injectable()
export class SearchHuntUseCase implements ISearchHuntUseCase {
  constructor(
    @inject(TYPES.HuntRepository) private readonly _hunts: IHuntRepository,
    @inject(TYPES.Clock) private readonly _clock: IClock,
  ) {}

  async execute({ actor, query, limit, cursor }: ISearchHuntInput): Promise<IEventPage> {
    assertPermission(actor, Permission.ALERTS_VIEW);
    // The request schema has checked this already; run again for any other caller.
    const [problem] = conditionProblems(RuleSource.EVENTS, query.conditions);
    if (problem) throw new AppError(AppErrorCode.VALIDATION_ERROR, problem.message);

    const range = resolveTimeRange(query, this._clock.now(), {
      defaultMs: HUNT_LIMITS.DEFAULT_RANGE_DAYS * DAY_MS,
      maxDays: EVENT_QUERY_LIMITS.MAX_RANGE_DAYS,
    });
    const rows = await this._hunts.findPage(
      { conditions: query.conditions, q: query.q, ...range },
      cursor ? decodeEventCursor(cursor) : null,
      limit + 1,
      HUNT_LIMITS.STATEMENT_TIMEOUT_MS,
    );
    return toEventPage(rows, limit);
  }
}
