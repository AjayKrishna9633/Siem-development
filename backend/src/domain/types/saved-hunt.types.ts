import type { HuntRange } from '../enums/HuntRange.ts';
import type { IRuleCondition } from './detection-rule.types.ts';

// The question, never its results.
export interface ISavedHuntContents {
  name: string;
  conditions: IRuleCondition[];
  q: string | null;
  range: HuntRange;
  shared: boolean;
}
