import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { IFimChangeRepository } from '../../interfaces/repositories/fim-change.repository.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IFimChangeDetail, IFimChangePage } from '../../types/use-case/fim.types.ts';
import type {
  IGetFimChangeUseCase,
  IListFimChangesInput,
  IListFimChangesUseCase,
} from '../../interfaces/use-cases/fim.interface.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { assertPermission } from '../shared/access.ts';
import { decodeEventCursor, encodeEventCursor, resolveEventRange } from '../events/event-paging.ts';

// FIM changes page like events: the same time range rules (24 h default, 90 days at most) and
// cursor. Reading them isn't audited.
@injectable()
export class ListFimChangesUseCase implements IListFimChangesUseCase {
  constructor(
    @inject(TYPES.FimChangeRepository) private readonly _changes: IFimChangeRepository,
    @inject(TYPES.Clock) private readonly _clock: IClock,
  ) {}

  async execute(input: IListFimChangesInput): Promise<IFimChangePage> {
    assertPermission(input.actor, Permission.ALERTS_VIEW);
    const { from, to } = resolveEventRange(input.query, this._clock.now());
    const cursor = input.cursor ? decodeEventCursor(input.cursor) : null;
    const rows = await this._changes.findPage(
      { ...input.query, from, to },
      cursor,
      input.limit + 1,
    );
    const items = rows.slice(0, input.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > input.limit && last
          ? encodeEventCursor({ eventTime: last.eventTime, id: last.id })
          : null,
    };
  }
}

@injectable()
export class GetFimChangeUseCase implements IGetFimChangeUseCase {
  constructor(@inject(TYPES.FimChangeRepository) private readonly _changes: IFimChangeRepository) {}

  async execute(input: { actor: IActor; id: string }): Promise<IFimChangeDetail> {
    assertPermission(input.actor, Permission.ALERTS_VIEW);
    const change = await this._changes.findById(input.id);
    if (!change) {
      throw new AppError(AppErrorCode.FIM_CHANGE_NOT_FOUND, ErrorMessage.FIM_CHANGE_NOT_FOUND);
    }
    return change;
  }
}
