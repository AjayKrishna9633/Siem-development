import type { IEventCursor, ISecurityEvent } from '../../types/use-case/event.types.ts';
import type { IHuntFilter } from '../../types/use-case/hunt.types.ts';

export interface IHuntRepository {
  // Events matching all conditions, newest first; those after the cursor when one is given. Reads
  // only, and gives up with HUNT_TIMEOUT when the query takes too long.
  findPage(
    filter: IHuntFilter,
    cursor: IEventCursor | null,
    limit: number,
    timeoutMs: number,
  ): Promise<ISecurityEvent[]>;
}
