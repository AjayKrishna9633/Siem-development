import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { ISecurityEventRepository } from '../../interfaces/repositories/security-event.repository.interface.ts';
import type { IListEventsUseCase } from '../../interfaces/use-cases/events.interface.ts';
import type { IListEventsInput } from '../../dtos/events/request/events-request.dto.ts';
import type { IEventPage } from '../../types/use-case/event.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { assertPermission } from '../shared/access.ts';
import { decodeEventCursor, encodeEventCursor, resolveEventRange } from './event-paging.ts';

// Viewing events is not audited, like agent details: it changes nothing.
@injectable()
export class ListEventsUseCase implements IListEventsUseCase {
  constructor(
    @inject(TYPES.SecurityEventRepository) private readonly _events: ISecurityEventRepository,
    @inject(TYPES.Clock) private readonly _clock: IClock,
  ) {}

  async execute(input: IListEventsInput): Promise<IEventPage> {
    assertPermission(input.actor, Permission.ALERTS_VIEW);

    const { from, to } = resolveEventRange(input.query, this._clock.now());
    const cursor = input.cursor ? decodeEventCursor(input.cursor) : null;

    const rows = await this._events.findPage({ ...input.query, from, to }, cursor, input.limit + 1);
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
