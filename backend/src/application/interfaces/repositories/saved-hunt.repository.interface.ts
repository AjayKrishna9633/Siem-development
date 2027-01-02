import type { ISavedHuntContents } from '../../../domain/types/saved-hunt.types.ts';
import type { ISavedHunt } from '../../types/use-case/saved-hunt.types.ts';
import type { IAuditRecord } from './audit-log.repository.interface.ts';

// Every read is as one person: someone else's private hunt is never returned.
export interface ISavedHuntRepository {
  // Their own and the shared ones, by name.
  listFor(userId: string): Promise<ISavedHunt[]>;
  // Null when they already have `limit`.
  create(
    ownerId: string,
    contents: ISavedHuntContents,
    limit: number,
    audit: (after: ISavedHunt) => IAuditRecord,
  ): Promise<ISavedHunt | null>;
  // Locks the hunt, asks what it becomes, then saves that and its audit record together. Deciding on
  // null leaves it as it was. Answers null when there is none they can see.
  change(
    id: string,
    userId: string,
    decide: (before: ISavedHunt) => ISavedHuntContents | null,
    audit: (before: ISavedHunt, after: ISavedHunt) => IAuditRecord,
  ): Promise<ISavedHunt | null>;
  // `check` throws to refuse. False when there is none they can see.
  delete(
    id: string,
    userId: string,
    check: (before: ISavedHunt) => void,
    audit: (before: ISavedHunt) => IAuditRecord,
  ): Promise<boolean>;
}
