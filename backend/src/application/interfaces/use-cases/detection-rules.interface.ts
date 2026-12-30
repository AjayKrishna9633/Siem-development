import type { IActor } from '../../types/use-case/actor.types.ts';
import type {
  ICreateRuleInput,
  IDetectionRulesResult,
  IPreviewRuleInput,
  IRuleCoverage,
  IRuleIdInput,
  IRulePreview,
  IRuleVersionInput,
  IRuleView,
  IUpdateRuleInput,
} from '../../types/use-case/detection-rule.types.ts';

export interface IProcessDetectionRulesUseCase {
  execute(): Promise<IDetectionRulesResult>;
}

export interface IListDetectionRulesUseCase {
  execute(input: { actor: IActor; archived: boolean }): Promise<IRuleView[]>;
}

export interface IGetRuleCoverageUseCase {
  execute(input: { actor: IActor }): Promise<IRuleCoverage>;
}

export interface IGetDetectionRuleUseCase {
  execute(input: IRuleIdInput): Promise<IRuleView>;
}

export interface ICreateDetectionRuleUseCase {
  execute(input: ICreateRuleInput): Promise<IRuleView>;
}

export interface IPreviewDetectionRuleUseCase {
  execute(input: IPreviewRuleInput): Promise<IRulePreview>;
}

export interface IUpdateDetectionRuleUseCase {
  execute(input: IUpdateRuleInput): Promise<IRuleView>;
}

export interface ISetDetectionRuleEnabledUseCase {
  execute(input: IRuleVersionInput & { enabled: boolean }): Promise<IRuleView>;
}

export interface IArchiveDetectionRuleUseCase {
  execute(input: IRuleVersionInput): Promise<IRuleView>;
}
