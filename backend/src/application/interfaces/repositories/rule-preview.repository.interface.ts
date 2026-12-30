import type {
  IRulePreviewLimits,
  IRulePreviewMatches,
  IStoredRule,
} from '../../types/use-case/detection-rule.types.ts';

export interface IRulePreviewRepository {
  // The newest rows of the last days that a rule matches. Reads only, and gives up with
  // RULE_PREVIEW_TIMEOUT when a query takes too long.
  recentMatches(rule: IStoredRule, limits: IRulePreviewLimits): Promise<IRulePreviewMatches>;
}
