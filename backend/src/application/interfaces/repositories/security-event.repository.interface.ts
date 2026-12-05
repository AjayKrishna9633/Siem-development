import type {
  IEventCursor,
  IEventFilter,
  ISecurityEvent,
  ISecurityEventDetail,
} from '../../types/use-case/event.types.ts';

// Reads agent events. Nothing in the API writes them: only the ingest service does.
export interface ISecurityEventRepository {
  // Newest first; rows after the cursor when one is given.
  findPage(
    filter: IEventFilter,
    cursor: IEventCursor | null,
    limit: number,
  ): Promise<ISecurityEvent[]>;
  findById(id: string): Promise<ISecurityEventDetail | null>;
}
