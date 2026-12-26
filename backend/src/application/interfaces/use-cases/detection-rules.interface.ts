import type { IDetectionRulesResult } from '../../types/use-case/detection-rule.types.ts';

export interface IProcessDetectionRulesUseCase {
  execute(): Promise<IDetectionRulesResult>;
}
