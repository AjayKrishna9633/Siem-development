import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IDetectionRule, IRuleView } from '../../types/use-case/detection-rule.types.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { RuleSource } from '../../../domain/enums/DetectionRule.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { hasPermission } from '../../../domain/policies/permissions.policy.ts';
import { ruleProblems } from '../../../domain/policies/rule-conditions.policy.ts';
import type { IRuleDefinition } from '../../../domain/types/detection-rule.types.ts';
import { assertPermission } from '../shared/access.ts';

type RuleErrorCode = Extract<
  keyof typeof AppErrorCode & keyof typeof ErrorMessage,
  `RULE_${string}`
>;

export const ruleError = (code: RuleErrorCode): AppError =>
  new AppError(AppErrorCode[code], ErrorMessage[code]);

export const toRuleView = (actor: IActor, rule: IDetectionRule): IRuleView => ({
  rule,
  showError: hasPermission(actor.role, Permission.RULES_EDIT),
});

export const definitionOf = (rule: IRuleDefinition): IRuleDefinition => ({
  name: rule.name,
  description: rule.description,
  type: rule.type,
  source: rule.source,
  conditions: rule.conditions.map(({ field, op, value }) => ({ field, op, value })),
  groupBy: rule.groupBy,
  thresholdCount: rule.thresholdCount,
  windowMinutes: rule.windowMinutes,
  severity: rule.severity,
  mitreIds: [...rule.mitreIds],
});

// The request schema has checked this already; run again so no other caller can save a rule the
// schema would refuse.
export const assertGoodRule = (definition: IRuleDefinition): void => {
  const [problem] = ruleProblems(definition);
  if (problem) throw new AppError(AppErrorCode.VALIDATION_ERROR, problem.message);
};

// A custom audit rule tells its author, through its alerts, which addresses did what in the audit
// log. So writing one takes the right to read that log.
export const assertMayWrite = (actor: IActor, source: RuleSource): void => {
  if (source === RuleSource.AUDIT) assertPermission(actor, Permission.AUDIT_VIEW);
};

// Archived and stale before anything else: a stale screen shouldn't get a misleading reason.
export const assertChangeable = (rule: IDetectionRule, version: number): void => {
  if (rule.archivedAt) throw ruleError('RULE_ARCHIVED');
  if (rule.version !== version) throw ruleError('RULE_CHANGED_ELSEWHERE');
};
