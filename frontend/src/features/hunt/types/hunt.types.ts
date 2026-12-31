import type { EventRange } from '@/features/events';
import type { IConditionDraft, IRuleCondition } from '@/features/rules';

// A hunt as it was searched, and as the URL keeps it.
export interface IHunt {
  conditions: IRuleCondition[];
  q?: string;
  range: EventRange;
  from?: string;
  to?: string;
}

// The same while it is being filled in.
export interface IHuntDraft extends Omit<IHunt, 'conditions' | 'q'> {
  conditions: IConditionDraft[];
  q: string;
}

// What POST /api/hunts/search takes.
export interface IHuntQuery {
  conditions: IRuleCondition[];
  q?: string;
  from?: string;
  to?: string;
  limit: number;
  cursor?: string;
}
