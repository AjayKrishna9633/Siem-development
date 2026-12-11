import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IFimSettingsRepository } from '../../interfaces/repositories/fim-settings.repository.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type { ILogger } from '../../interfaces/services/logger.interface.ts';
import type { IApplyCollectionBaselineUseCase } from '../../interfaces/use-cases/collection-baseline.interface.ts';
import type { IUpdateFimSettingsUseCase } from '../../interfaces/use-cases/fim-settings.interface.ts';
import type { IUpdateFimSettingsInput } from '../../dtos/fim-settings/request/fim-settings-request.dto.ts';
import type {
  FimBaselineApply,
  IFimSettingsSaveResult,
} from '../../types/use-case/fim-settings.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AuditAction, AuditTargetType } from '../../../domain/enums/AuditAction.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { COLLECTION_BASELINE_GROUP } from '../../../domain/policies/collection-baseline.policy.ts';
import {
  fimExtrasProblems,
  normalizeFimExtras,
} from '../../../domain/policies/fim-paths.policy.ts';
import type { FimExtras } from '../../../domain/types/fim-settings.types.ts';
import type { AuditJson } from '../../../domain/types/audit.types.ts';
import { assertPermission } from '../shared/access.ts';
import { fimExtrasChanges, toFimSettingsView } from './fim-settings-view.ts';

// The lists as plain JSON for the audit entry.
const auditLists = (extras: FimExtras): AuditJson => ({
  linux: { watch: extras.linux.watch, ignore: extras.linux.ignore },
  windows: { watch: extras.windows.watch, ignore: extras.windows.ignore },
});

@injectable()
export class UpdateFimSettingsUseCase implements IUpdateFimSettingsUseCase {
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.FimSettingsRepository) private readonly _settings: IFimSettingsRepository,
    @inject(TYPES.ApplyCollectionBaselineUseCase)
    private readonly _baseline: IApplyCollectionBaselineUseCase,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'fim-settings' });
  }

  async execute(input: IUpdateFimSettingsInput): Promise<IFimSettingsSaveResult> {
    assertPermission(input.actor, Permission.AGENTS_MANAGE);
    // The request schema has checked these already; the rules live in the domain and are run
    // again so no other caller can store a path the schema would refuse.
    const after = normalizeFimExtras(input.extras);
    const [problem] = fimExtrasProblems(after);
    if (problem) throw new AppError(AppErrorCode.VALIDATION_ERROR, problem.message);

    const before = await this._settings.get();
    if (before.version !== input.expectedVersion) this._changedElsewhere();
    const { added, removed, changed } = fimExtrasChanges(before.extras, after);
    if (!changed) return { settings: toFimSettingsView(before), baseline: null };

    const saved = await this._settings.save(after, input.expectedVersion, input.actor.userId);
    if (!saved) this._changedElsewhere();

    await this._audit.record({
      action: AuditAction.AGENT_FIM_SETTINGS_CHANGED,
      targetType: AuditTargetType.AGENT_GROUP,
      targetId: COLLECTION_BASELINE_GROUP,
      targetLabel: COLLECTION_BASELINE_GROUP,
      metadata: {
        before: auditLists(before.extras),
        after: auditLists(after),
        added,
        removed,
        version: saved.version,
      },
    });
    return { settings: toFimSettingsView(saved), baseline: await this._applyNow() };
  }

  // Agents get the new paths now rather than at the baseline job's next hourly check. If Wazuh
  // can't be reached the save still stands: the job writes it once Wazuh answers.
  private async _applyNow(): Promise<FimBaselineApply> {
    try {
      const result = await this._baseline.execute();
      return result.status === 'conflict' ? 'conflict' : 'applied';
    } catch (err) {
      this._logger.warn('Saved file integrity paths; agent.conf will be updated later', {
        reason: err instanceof Error ? err.message : 'unknown',
      });
      return 'pending';
    }
  }

  private _changedElsewhere(): never {
    throw new AppError(
      AppErrorCode.FIM_SETTINGS_CHANGED_ELSEWHERE,
      ErrorMessage.FIM_SETTINGS_CHANGED_ELSEWHERE,
    );
  }
}
