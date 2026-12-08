import type { IEventCursor } from '../../types/use-case/event.types.ts';
import type {
  IFimChange,
  IFimChangeDetail,
  IFimChangeFilter,
} from '../../types/use-case/fim.types.ts';

// File integrity changes: the FIM alerts among the stored agent events, read back as before /
// after states.
export interface IFimChangeRepository {
  findPage(
    filter: IFimChangeFilter,
    cursor: IEventCursor | null,
    limit: number,
  ): Promise<IFimChange[]>;
  // null when there's no such event, or it isn't a FIM change.
  findById(id: string): Promise<IFimChangeDetail | null>;
}
