import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ISavedHuntRepository } from '../../src/application/interfaces/repositories/saved-hunt.repository.interface.ts';
import type { IAuditService } from '../../src/application/interfaces/services/audit.service.interface.ts';
import type { ISavedHunt } from '../../src/application/types/use-case/saved-hunt.types.ts';
import {
  DeleteSavedHuntUseCase,
  ListSavedHuntsUseCase,
  SaveHuntUseCase,
  UnshareSavedHuntUseCase,
  UpdateSavedHuntUseCase,
} from '../../src/application/use-cases/hunts/saved-hunts.usecases.ts';
import { RuleOperator } from '../../src/domain/enums/DetectionRule.ts';
import { HuntRange } from '../../src/domain/enums/HuntRange.ts';
import { UserRole } from '../../src/domain/enums/UserRole.ts';
import * as permissions from '../../src/domain/policies/permissions.policy.ts';

vi.mock('../../src/domain/policies/permissions.policy.ts', { spy: true });

const contents = {
  name: 'Failed logins',
  conditions: [{ field: 'rule_id', op: RuleOperator.EQUALS, value: '5710' }],
  q: null,
  range: HuntRange.WEEK,
  shared: false,
};
const PRIVATE: ISavedHunt = {
  ...contents,
  id: 'h1',
  owner: { id: 'owner', name: 'Owner' },
  createdAt: new Date(0),
  updatedAt: new Date(0),
};
const admin = { userId: 'admin', role: UserRole.ADMIN };

// A repository that forgot to leave out other people's private hunts.
const setup = () => {
  const repository = {
    listFor: vi.fn<ISavedHuntRepository['listFor']>(),
    create: vi.fn<ISavedHuntRepository['create']>(),
    change: vi.fn<ISavedHuntRepository['change']>((_id, _userId, decide) => {
      decide(PRIVATE);
      return Promise.resolve(PRIVATE);
    }),
    delete: vi.fn<ISavedHuntRepository['delete']>((_id, _userId, check) => {
      check(PRIVATE);
      return Promise.resolve(true);
    }),
  };
  const audit = { prepare: vi.fn() } as unknown as IAuditService;
  return { repository, audit };
};

describe('saved hunts use cases', () => {
  beforeEach(() => void vi.mocked(permissions.hasPermission).mockClear());

  // Every real role may read events, so the endpoints' tests can't reach this.
  it('refuse someone without alerts.view, before anything is read', async () => {
    const { repository, audit } = setup();
    const runs = [
      () => new ListSavedHuntsUseCase(repository).execute({ actor: admin }),
      () => new SaveHuntUseCase(repository, audit).execute({ actor: admin, contents }),
      () =>
        new UpdateSavedHuntUseCase(repository, audit).execute({ actor: admin, id: 'h1', contents }),
      () => new UnshareSavedHuntUseCase(repository, audit).execute({ actor: admin, id: 'h1' }),
      () => new DeleteSavedHuntUseCase(repository, audit).execute({ actor: admin, id: 'h1' }),
    ];
    for (const run of runs) {
      vi.mocked(permissions.hasPermission).mockReturnValueOnce(false);
      await expect(run()).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(permissions.hasPermission).toHaveBeenLastCalledWith(UserRole.ADMIN, 'alerts.view');
    }
    for (const method of Object.values(repository)) expect(method).not.toHaveBeenCalled();
  });

  it('check the contents themselves', async () => {
    const { repository, audit } = setup();
    const bad = { ...contents, conditions: [] };
    await expect(
      new SaveHuntUseCase(repository, audit).execute({ actor: admin, contents: bad }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      new UpdateSavedHuntUseCase(repository, audit).execute({
        actor: admin,
        id: 'h1',
        contents: bad,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.change).not.toHaveBeenCalled();
  });

  it("don't admit that someone else's private hunt exists, even if the repository returns it", async () => {
    const { repository, audit } = setup();
    const input = { actor: admin, id: 'h1' };
    for (const run of [
      () => new UpdateSavedHuntUseCase(repository, audit).execute({ ...input, contents }),
      () => new UnshareSavedHuntUseCase(repository, audit).execute(input),
      () => new DeleteSavedHuntUseCase(repository, audit).execute(input),
    ]) {
      await expect(run()).rejects.toMatchObject({ code: 'SAVED_HUNT_NOT_FOUND' });
    }
  });
});
