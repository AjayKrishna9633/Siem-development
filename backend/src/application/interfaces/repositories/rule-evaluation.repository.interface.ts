import type {
  ILockedRule,
  IRuleOpenAlert,
  IStoredRule,
  RuleRange,
} from '../../types/use-case/detection-rule.types.ts';
import type { IHitSpan, IRuleHit } from '../../../domain/types/detection-rule.types.ts';
import type { INewAlertNotificationQueue } from './alert-notification-queue.interface.ts';

// Everything judging a rule needs to read. It has no writes, so whoever holds only this can't
// change anything.
export interface IRuleEventReader {
  // The range's matching rows that have a value for the group field.
  readHits(rule: IStoredRule, range: RuleRange): Promise<IRuleHit[]>;
  // Matching rows of these keys within a time span, never past the range; the newest per key.
  lookBack(
    rule: IStoredRule,
    range: RuleRange,
    keys: readonly string[],
    span: IHitSpan,
  ): Promise<IRuleHit[]>;
  // The rule's open alerts for these keys that touch the span.
  openAlerts(ruleId: string, keys: readonly string[], span: IHitSpan): Promise<IRuleOpenAlert[]>;
  // When the newest closed alert of each key was last seen, in microseconds.
  lastClosed(ruleId: string, keys: readonly string[]): Promise<Map<string, number>>;
}

// One batch of one rule, in one transaction that holds the rule's row.
export interface IRuleBatch extends IRuleEventReader, INewAlertNotificationQueue {
  // Null when the rule was disabled or archived meanwhile.
  lockRule(ruleId: string): Promise<ILockedRule | null>;
  // Null when nothing is new.
  nextRange(rule: IStoredRule): Promise<{ range: RuleRange; more: boolean } | null>;
  createAlert(rule: IStoredRule, key: string, hits: readonly IRuleHit[]): Promise<string>;
  extendAlert(rule: IStoredRule, alert: IRuleOpenAlert, hits: readonly IRuleHit[]): Promise<void>;
  // Moves the cursor past the range and clears the last error. Never touches the version.
  finish(ruleId: string, range: RuleRange | null, fired: boolean): Promise<void>;
}

export interface IRuleEvaluationRepository {
  enabledRules(): Promise<{ id: string; name: string }[]>;
  runBatch<T>(work: (batch: IRuleBatch) => Promise<T>): Promise<T>;
  // Outside the failed batch's transaction, whose rollback would undo it. True when the rule was
  // working until now.
  saveFailure(ruleId: string, message: string): Promise<boolean>;
}
