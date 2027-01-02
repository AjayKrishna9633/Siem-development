import * as fc from 'fast-check';
import { describe, it } from 'vitest';
import { savedHuntAccess } from '../../../src/domain/policies/saved-hunt.policy.ts';

const id = fc.constantFrom('a', 'b', 'c');
const cases = fc.record({ ownerId: id, userId: id, shared: fc.boolean(), canCurate: fc.boolean() });

describe('who may do what with a saved hunt', () => {
  it('shows a private hunt to nobody but its owner, whatever their role', () => {
    return fc.assert(
      fc.property(cases, ({ ownerId, userId, shared, canCurate }) => {
        const access = savedHuntAccess({ ownerId, shared }, { userId, canCurate });
        return access.see === (ownerId === userId || shared);
      }),
    );
  });

  it('lets only the owner change one, and never allows more than seeing does', () => {
    return fc.assert(
      fc.property(cases, ({ ownerId, userId, shared, canCurate }) => {
        const access = savedHuntAccess({ ownerId, shared }, { userId, canCurate });
        return (
          access.edit === (ownerId === userId) && (access.see || !(access.edit || access.unshare))
        );
      }),
    );
  });
});
