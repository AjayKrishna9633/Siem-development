import { isDeepStrictEqual } from 'node:util';
import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import { RULE_LIMITS } from '../../../domain/constants/detection-rules.ts';
import { AuditAction, AuditTargetType } from '../../../domain/enums/AuditAction.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import type { AuditMetadata } from '../../../domain/types/audit.types.ts';
import type { IRuleDefinition } from '../../../domain/types/detection-rule.types.ts';
import type { IAuditRecord } from '../../interfaces/repositories/audit-log.repository.interface.ts';
import type { IDetectionRuleRepository } from '../../interfaces/repositories/detection-rule.repository.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type {
  IArchiveDetectionRuleUseCase,
  ICreateDetectionRuleUseCase,
  ISetDetectionRuleEnabledUseCase,
  IUpdateDetectionRuleUseCase,
} from '../../interfaces/use-cases/detection-rules.interface.ts';
import type {
  ICreateRuleInput,
  IDetectionRule,
  IRuleVersionInput,
  IRuleView,
  IUpdateRuleInput,
} from '../../types/use-case/detection-rule.types.ts';
import { assertPermission } from '../shared/access.ts';
import {
  assertChangeable,
  assertGoodRule,
  assertMayWrite,
  definitionOf,
  ruleError,
  toRuleView,
} from './rule-access.ts';

const auditRule = (
  audit: IAuditService,
  action: AuditAction,
  rule: IDetectionRule,
  metadata: AuditMetadata,
): IAuditRecord =>
  audit.prepare({
    action,
    targetType: AuditTargetType.DETECTION_RULE,
    targetId: rule.id,
    targetLabel: rule.name,
    metadata: { ...metadata, version: rule.version },
  });

const auditDefinition = (rule: IRuleDefinition): AuditMetadata => {
  const { conditions, ...rest } = definitionOf(rule);
  return { ...rest, conditions: conditions.map((c) => ({ ...c })) };
};

@injectable()
export class CreateDetectionRuleUseCase implements ICreateDetectionRuleUseCase {
  constructor(
    @inject(TYPES.DetectionRuleRepository) private readonly _rules: IDetectionRuleRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute({ actor, definition, enabled }: ICreateRuleInput): Promise<IRuleView> {
    assertPermission(actor, Permission.RULES_EDIT);
    assertMayWrite(actor, definition.source);
    assertGoodRule(definition);
    const rule = await this._rules.create(
      { definition: definitionOf(definition), enabled, createdBy: actor.userId },
      RULE_LIMITS.RULES,
      (after) =>
        auditRule(this._audit, AuditAction.RULE_CREATED, after, {
          after: { ...auditDefinition(after), enabled: after.enabled },
        }),
    );
    if (!rule) throw ruleError('RULE_LIMIT');
    return toRuleView(actor, rule);
  }
}

@injectable()
export class UpdateDetectionRuleUseCase implements IUpdateDetectionRuleUseCase {
  constructor(
    @inject(TYPES.DetectionRuleRepository) private readonly _rules: IDetectionRuleRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute(input: IUpdateRuleInput): Promise<IRuleView> {
    const { actor, id, version } = input;
    assertPermission(actor, Permission.RULES_EDIT);
    const definition = definitionOf(input.definition);
    assertGoodRule(definition);
    const rule = await this._rules.change(
      id,
      actor.userId,
      (before) => {
        assertChangeable(before, version);
        this.assertAllowed(before, definition);
        if (!before.builtin) assertMayWrite(actor, before.source);
        return isDeepStrictEqual(definitionOf(before), definition)
          ? null
          : { kind: 'edit', definition };
      },
      (before, after) =>
        auditRule(this._audit, AuditAction.RULE_UPDATED, after, {
          before: auditDefinition(before),
          after: auditDefinition(after),
        }),
    );
    if (!rule) throw ruleError('RULE_NOT_FOUND');
    return toRuleView(actor, rule);
  }

  private assertAllowed(before: IDetectionRule, after: IRuleDefinition): void {
    if (before.builtin) {
      const { thresholdCount, windowMinutes, severity } = after;
      const tuned = { ...definitionOf(before), thresholdCount, windowMinutes, severity };
      if (!isDeepStrictEqual(tuned, after)) throw ruleError('RULE_BUILTIN_LOCKED');
      return;
    }
    // Open alerts are found by their group key: another grouping could mix unrelated ones.
    if (
      before.type !== after.type ||
      before.source !== after.source ||
      before.groupBy !== after.groupBy
    ) {
      throw ruleError('RULE_FIELDS_FIXED');
    }
  }
}

@injectable()
export class SetDetectionRuleEnabledUseCase implements ISetDetectionRuleEnabledUseCase {
  constructor(
    @inject(TYPES.DetectionRuleRepository) private readonly _rules: IDetectionRuleRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute(input: IRuleVersionInput & { enabled: boolean }): Promise<IRuleView> {
    const { actor, id, version, enabled } = input;
    assertPermission(actor, Permission.RULES_EDIT);
    const rule = await this._rules.change(
      id,
      actor.userId,
      (before) => {
        assertChangeable(before, version);
        // Turning on a rule that is on must not move its cursor past rows it hasn't read.
        if (before.enabled === enabled) return null;
        return { kind: enabled ? 'enable' : 'disable' };
      },
      (before, after) =>
        auditRule(
          this._audit,
          enabled ? AuditAction.RULE_ENABLED : AuditAction.RULE_DISABLED,
          after,
          { before: { enabled: before.enabled }, after: { enabled: after.enabled } },
        ),
    );
    if (!rule) throw ruleError('RULE_NOT_FOUND');
    return toRuleView(actor, rule);
  }
}

// Never deleted: alerts point at the rule that raised them.
@injectable()
export class ArchiveDetectionRuleUseCase implements IArchiveDetectionRuleUseCase {
  constructor(
    @inject(TYPES.DetectionRuleRepository) private readonly _rules: IDetectionRuleRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute({ actor, id, version }: IRuleVersionInput): Promise<IRuleView> {
    assertPermission(actor, Permission.RULES_EDIT);
    const rule = await this._rules.change(
      id,
      actor.userId,
      (before) => {
        assertChangeable(before, version);
        if (before.builtin) throw ruleError('RULE_BUILTIN_LOCKED');
        // Archiving is for good, so only someone who could write the rule again may do it.
        assertMayWrite(actor, before.source);
        return { kind: 'archive' };
      },
      (before, after) =>
        auditRule(this._audit, AuditAction.RULE_ARCHIVED, after, {
          before: { archived: false, enabled: before.enabled },
          after: { archived: true, enabled: after.enabled },
        }),
    );
    if (!rule) throw ruleError('RULE_NOT_FOUND');
    return toRuleView(actor, rule);
  }
}
