import type { IRuleCondition } from '../../../../domain/types/detection-rule.types.ts';
import type { ISavedHunt } from '../../../types/use-case/saved-hunt.types.ts';
import { iso } from '../../dates.ts';

export interface ISavedHuntDto {
  id: string;
  name: string;
  conditions: IRuleCondition[];
  q: string | null;
  range: string;
  shared: boolean;
  owner: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
}

export const toSavedHuntDto = (hunt: ISavedHunt): ISavedHuntDto => ({
  id: hunt.id,
  name: hunt.name,
  conditions: hunt.conditions.map(({ field, op, value }) => ({ field, op, value })),
  q: hunt.q,
  range: hunt.range,
  shared: hunt.shared,
  owner: { id: hunt.owner.id, name: hunt.owner.name },
  createdAt: iso(hunt.createdAt),
  updatedAt: iso(hunt.updatedAt),
});
