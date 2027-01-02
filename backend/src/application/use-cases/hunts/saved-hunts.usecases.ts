import { isDeepStrictEqual } from 'node:util';
import { injectable, inject } from 'inversify';
import { SAVED_HUNT_LIMITS } from '../../../domain/constants/hunts.ts';
import TYPES from '../../../domain/constants/types.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { AuditAction, AuditTargetType } from '../../../domain/enums/AuditAction.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { hasPermission } from '../../../domain/policies/permissions.policy.ts';
import {
  savedHuntAccess,
  savedHuntProblems,
  type IHuntAccess,
} from '../../../domain/policies/saved-hunt.policy.ts';
import type { AuditMetadata } from '../../../domain/types/audit.types.ts';
import type { ISavedHuntContents } from '../../../domain/types/saved-hunt.types.ts';
import type { IAuditRecord } from '../../interfaces/repositories/audit-log.repository.interface.ts';
import type { ISavedHuntRepository } from '../../interfaces/repositories/saved-hunt.repository.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type {
  IDeleteSavedHuntUseCase,
  IListSavedHuntsUseCase,
  ISaveHuntUseCase,
  IUnshareSavedHuntUseCase,
  IUpdateSavedHuntUseCase,
} from '../../interfaces/use-cases/saved-hunts.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type {
  IListSavedHuntsInput,
  ISavedHunt,
  ISavedHuntInput,
  ISaveHuntInput,
  IUpdateSavedHuntInput,
} from '../../types/use-case/saved-hunt.types.ts';
import { assertPermission } from '../shared/access.ts';

const contentsOf = (hunt: ISavedHuntContents): ISavedHuntContents => ({
  name: hunt.name.trim(),
  conditions: hunt.conditions.map(({ field, op, value }) => ({ field, op, value })),
  q: hunt.q,
  range: hunt.range,
  shared: hunt.shared,
});

// The request schema has checked this already; run again for any other caller.
const assertGoodHunt = (contents: ISavedHuntContents): void => {
  const [problem] = savedHuntProblems(contents);
  if (problem) throw new AppError(AppErrorCode.VALIDATION_ERROR, problem.message);
};

const notFound = () =>
  new AppError(AppErrorCode.SAVED_HUNT_NOT_FOUND, ErrorMessage.SAVED_HUNT_NOT_FOUND);

const assertMay = (actor: IActor, action: 'edit' | 'unshare', hunt: ISavedHunt): void => {
  const access: IHuntAccess = savedHuntAccess(
    { ownerId: hunt.owner.id, shared: hunt.shared },
    { userId: actor.userId, canCurate: hasPermission(actor.role, Permission.RULES_EDIT) },
  );
  // The repository has left these out already.
  if (!access.see) throw notFound();
  if (!access[action]) {
    throw new AppError(AppErrorCode.FORBIDDEN, ErrorMessage.SAVED_HUNT_NOT_OWNER);
  }
};

const auditContents = (hunt: ISavedHuntContents): AuditMetadata => {
  const { conditions, ...rest } = contentsOf(hunt);
  return { ...rest, conditions: conditions.map((c) => ({ ...c })) };
};

// Private hunts too: the audit log holds every change in full.
const auditHunt = (
  audit: IAuditService,
  action: AuditAction,
  hunt: ISavedHunt,
  metadata: AuditMetadata,
): IAuditRecord =>
  audit.prepare({
    action,
    targetType: AuditTargetType.SAVED_HUNT,
    targetId: hunt.id,
    targetLabel: hunt.name,
    metadata: { ownerId: hunt.owner.id, ...metadata },
  });

@injectable()
export class ListSavedHuntsUseCase implements IListSavedHuntsUseCase {
  constructor(@inject(TYPES.SavedHuntRepository) private readonly _hunts: ISavedHuntRepository) {}

  async execute({ actor }: IListSavedHuntsInput): Promise<ISavedHunt[]> {
    assertPermission(actor, Permission.ALERTS_VIEW);
    return this._hunts.listFor(actor.userId);
  }
}

@injectable()
export class SaveHuntUseCase implements ISaveHuntUseCase {
  constructor(
    @inject(TYPES.SavedHuntRepository) private readonly _hunts: ISavedHuntRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute({ actor, contents }: ISaveHuntInput): Promise<ISavedHunt> {
    assertPermission(actor, Permission.ALERTS_VIEW);
    assertGoodHunt(contents);
    const hunt = await this._hunts.create(
      actor.userId,
      contentsOf(contents),
      SAVED_HUNT_LIMITS.PER_PERSON,
      (after) =>
        auditHunt(this._audit, AuditAction.HUNT_SAVED, after, { after: auditContents(after) }),
    );
    if (!hunt) throw new AppError(AppErrorCode.SAVED_HUNT_LIMIT, ErrorMessage.SAVED_HUNT_LIMIT);
    return hunt;
  }
}

@injectable()
export class UpdateSavedHuntUseCase implements IUpdateSavedHuntUseCase {
  constructor(
    @inject(TYPES.SavedHuntRepository) private readonly _hunts: ISavedHuntRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute({ actor, id, contents }: IUpdateSavedHuntInput): Promise<ISavedHunt> {
    assertPermission(actor, Permission.ALERTS_VIEW);
    assertGoodHunt(contents);
    const next = contentsOf(contents);
    const hunt = await this._hunts.change(
      id,
      actor.userId,
      (before) => {
        assertMay(actor, 'edit', before);
        return isDeepStrictEqual(contentsOf(before), next) ? null : next;
      },
      (before, after) =>
        auditHunt(this._audit, AuditAction.HUNT_UPDATED, after, {
          before: auditContents(before),
          after: auditContents(after),
        }),
    );
    if (!hunt) throw notFound();
    return hunt;
  }
}

@injectable()
export class UnshareSavedHuntUseCase implements IUnshareSavedHuntUseCase {
  constructor(
    @inject(TYPES.SavedHuntRepository) private readonly _hunts: ISavedHuntRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute({ actor, id }: ISavedHuntInput): Promise<void> {
    assertPermission(actor, Permission.ALERTS_VIEW);
    const hunt = await this._hunts.change(
      id,
      actor.userId,
      (before) => {
        assertMay(actor, 'unshare', before);
        return before.shared ? { ...contentsOf(before), shared: false } : null;
      },
      (before, after) =>
        auditHunt(this._audit, AuditAction.HUNT_UNSHARED, after, {
          before: { shared: before.shared },
          after: { shared: after.shared },
        }),
    );
    if (!hunt) throw notFound();
  }
}

// For good: nothing refers to a saved hunt, and the audit log keeps what it was.
@injectable()
export class DeleteSavedHuntUseCase implements IDeleteSavedHuntUseCase {
  constructor(
    @inject(TYPES.SavedHuntRepository) private readonly _hunts: ISavedHuntRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute({ actor, id }: ISavedHuntInput): Promise<void> {
    assertPermission(actor, Permission.ALERTS_VIEW);
    const deleted = await this._hunts.delete(
      id,
      actor.userId,
      (before) => assertMay(actor, 'edit', before),
      (before) =>
        auditHunt(this._audit, AuditAction.HUNT_DELETED, before, { before: auditContents(before) }),
    );
    if (!deleted) throw notFound();
  }
}
