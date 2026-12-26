import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import type { IDetectionRuleRepository } from '../../interfaces/repositories/detection-rule.repository.interface.ts';
import type {
  IGetDetectionRuleUseCase,
  IListDetectionRulesUseCase,
} from '../../interfaces/use-cases/detection-rules.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IRuleIdInput, IRuleView } from '../../types/use-case/detection-rule.types.ts';
import { assertPermission } from '../shared/access.ts';
import { ruleError, toRuleView } from './rule-access.ts';

@injectable()
export class ListDetectionRulesUseCase implements IListDetectionRulesUseCase {
  constructor(
    @inject(TYPES.DetectionRuleRepository) private readonly _rules: IDetectionRuleRepository,
  ) {}

  async execute({ actor, archived }: { actor: IActor; archived: boolean }): Promise<IRuleView[]> {
    assertPermission(actor, Permission.ALERTS_VIEW);
    return (await this._rules.list(archived)).map((rule) => toRuleView(actor, rule));
  }
}

// Archived rules too: old alerts link to them.
@injectable()
export class GetDetectionRuleUseCase implements IGetDetectionRuleUseCase {
  constructor(
    @inject(TYPES.DetectionRuleRepository) private readonly _rules: IDetectionRuleRepository,
  ) {}

  async execute({ actor, id }: IRuleIdInput): Promise<IRuleView> {
    assertPermission(actor, Permission.ALERTS_VIEW);
    const rule = await this._rules.findById(id);
    if (!rule) throw ruleError('RULE_NOT_FOUND');
    return toRuleView(actor, rule);
  }
}
