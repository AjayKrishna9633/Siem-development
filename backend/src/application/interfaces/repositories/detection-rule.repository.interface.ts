import type { IRuleDefinition } from '../../../domain/types/detection-rule.types.ts';
import type { IDetectionRule, RuleChange } from '../../types/use-case/detection-rule.types.ts';
import type { IAuditRecord } from './audit-log.repository.interface.ts';

export interface IDetectionRuleRepository {
  list(archived: boolean): Promise<IDetectionRule[]>;
  findById(id: string): Promise<IDetectionRule | null>;
  // Starts at the newest row, so a new rule raises nothing for history. Null at the limit.
  create(
    rule: { definition: IRuleDefinition; enabled: boolean; createdBy: string },
    limit: number,
    audit: (after: IDetectionRule) => IAuditRecord,
  ): Promise<IDetectionRule | null>;
  // Locks the rule, asks what to change, then saves that and its audit record together. Deciding on
  // null leaves everything as it was. Answers null when there is no such rule.
  // The engine's cursor, last fired time and last error are only ever touched by 'enable'.
  change(
    id: string,
    changedBy: string,
    decide: (before: IDetectionRule) => RuleChange | null,
    audit: (before: IDetectionRule, after: IDetectionRule) => IAuditRecord,
  ): Promise<IDetectionRule | null>;
}
