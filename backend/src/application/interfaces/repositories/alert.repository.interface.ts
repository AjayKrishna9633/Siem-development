import type { IAuditRecord } from './audit-log.repository.interface.ts';
import type {
  IAgentAlertCount,
  IAlert,
  IAlertCursor,
  IAlertEventCursor,
  IAlertEventLink,
  IAlertFilter,
  IAlertHistoryEntry,
  IAlertNote,
  IAlertPatch,
  IAlertSummary,
  IAlertTechniqueGroup,
  ILifecycleNotice,
} from '../../types/use-case/alert.types.ts';

export interface INewAlertNote {
  authorId: string;
  authorName: string;
  body: string;
}

// The alert's state under lock, for checks a note must pass.
export interface IAlertNoteGuard {
  escalated: boolean;
  noteCount: number;
}

export interface IAlertRepository {
  findPage(filter: IAlertFilter, cursor: IAlertCursor | null, limit: number): Promise<IAlert[]>;
  countByTechniques(filter: IAlertFilter): Promise<IAlertTechniqueGroup[]>;
  summary(userId: string): Promise<IAlertSummary>;
  countOpenByAgent(): Promise<IAgentAlertCount[]>;
  findById(id: string): Promise<IAlert | null>;
  findNotes(alertId: string): Promise<IAlertNote[]>;
  findEvents(
    alertId: string,
    cursor: IAlertEventCursor | null,
    limit: number,
  ): Promise<IAlertEventLink[]>;
  findHistory(alertId: string, limit: number): Promise<IAlertHistoryEntry[]>;
  // Applies the patch only at this version and writes the audit row, and queues the notice,
  // in the same transaction. A change that doesn't apply queues nothing.
  update(
    id: string,
    expectedVersion: number,
    patch: IAlertPatch,
    audit: (after: IAlert) => IAuditRecord,
    notice?: ILifecycleNotice,
  ): Promise<IAlert | null>;
  // guard runs with the alert locked and throws to refuse; null if the alert is missing.
  addNote(
    alertId: string,
    note: INewAlertNote,
    guard: (state: IAlertNoteGuard) => void,
    audit: (note: IAlertNote) => IAuditRecord,
  ): Promise<IAlertNote | null>;
}
