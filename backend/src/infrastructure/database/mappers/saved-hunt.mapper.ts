import type { HuntRange } from '../../../domain/enums/HuntRange.ts';
import type { IRuleCondition } from '../../../domain/types/detection-rule.types.ts';
import type { ISavedHunt } from '../../../application/types/use-case/saved-hunt.types.ts';
import type { ISavedHuntRow } from '../rows/saved-hunt.row.ts';

export const toSavedHunt = (r: ISavedHuntRow): ISavedHunt => ({
  id: r.id,
  owner: { id: r.owner_id, name: r.owner_name },
  name: r.name,
  // Checked before it was saved, and again when it is searched.
  conditions: r.conditions as IRuleCondition[],
  q: r.q,
  range: r.range as HuntRange,
  shared: r.shared,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
