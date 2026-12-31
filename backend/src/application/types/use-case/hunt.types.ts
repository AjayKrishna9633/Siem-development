import type { IRuleCondition } from '../../../domain/types/detection-rule.types.ts';
import type { IActor } from './actor.types.ts';

export interface IHuntQuery {
  conditions: IRuleCondition[];
  q?: string;
  from?: Date;
  to?: Date;
}

// from is always set by the use case.
export interface IHuntFilter extends IHuntQuery {
  from: Date;
}

export interface ISearchHuntInput {
  actor: IActor;
  query: IHuntQuery;
  limit: number;
  cursor?: string;
}
