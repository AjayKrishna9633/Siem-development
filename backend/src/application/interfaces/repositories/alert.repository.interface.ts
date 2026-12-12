import type { IAuditRecord } from './audit-log.repository.interface.ts';
import type {
  IAlert,
  IAlertCursor,
  IAlertEventCursor,
  IAlertEventLink,
  IAlertFilter,
  IAlertHistoryEntry,
  IAlertNote,
  IAlertPatch,
  IAlertSummary,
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
  summary(userId: string): Promise<IAlertSummary>;
  findById(id: string): Promise<IAlert | null>;
  findNotes(alertId: string): Promise<IAlertNote[]>;
  findEvents(
    alertId: string,
    cursor: IAlertEventCursor | null,
    limit: number,
  ): Promise<IAlertEventLink[]>;
  findHistory(alertId: string, limit: number): Promise<IAlertHistoryEntry[]>;
  // Applies the patch only at this version and writes the audit row in the same transaction.
  update(
    id: string,
    expectedVersion: number,
    patch: IAlertPatch,
    audit: (after: IAlert) => IAuditRecord,
  ): Promise<IAlert | null>;
  // guard runs with the alert locked and throws to refuse; null if the alert is missing.
  addNote(
    alertId: string,
    note: INewAlertNote,
    guard: (state: IAlertNoteGuard) => void,
    audit: (note: IAlertNote) => IAuditRecord,
  ): Promise<IAlertNote | null>;
}
