import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAgentManager } from '../../interfaces/services/agent-manager.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type { IFimSettingsRepository } from '../../interfaces/repositories/fim-settings.repository.interface.ts';
import type {
  IApplyCollectionBaselineUseCase,
  ICollectionBaselineResult,
} from '../../interfaces/use-cases/collection-baseline.interface.ts';
import { AuditAction, AuditTargetType } from '../../../domain/enums/AuditAction.ts';
import { SYSTEM_ACTOR } from '../../../domain/constants/audit.ts';
import {
  buildBaselineBlock,
  mergeBaseline,
} from '../../../domain/policies/collection-baseline.policy.ts';
import { usableFimExtras } from '../../../domain/policies/fim-paths.policy.ts';
import {
  BASELINE_VERSION,
  COLLECTION_BASELINE_GROUP,
} from '../../../domain/constants/fim-baseline.ts';

// Keeps SIEMple's agent baseline (log collection and file watching, plus the paths administrators
// add in Settings → File integrity) in the 'default' group's agent.conf: adds it when it's
// missing, refreshes it when SIEMple's version or the administrators' paths change, and never
// touches the rest of the file.
@injectable()
export class ApplyCollectionBaselineUseCase implements IApplyCollectionBaselineUseCase {
  constructor(
    @inject(TYPES.AgentManager) private readonly _manager: IAgentManager,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
    @inject(TYPES.FimSettingsRepository) private readonly _fimSettings: IFimSettingsRepository,
  ) {}

  async execute(): Promise<ICollectionBaselineResult> {
    const group = COLLECTION_BASELINE_GROUP;
    // Checked again here, not trusted from the database: a row saved before a rule tightened
    // loses only the entries the rule now refuses.
    const extras = usableFimExtras((await this._fimSettings.get()).extras);
    const merge = mergeBaseline(
      await this._manager.getGroupConfiguration(group),
      buildBaselineBlock(extras),
    );
    if (merge.status === 'unchanged') return { status: 'unchanged', group };
    if (merge.status === 'conflict') return { status: 'conflict', group, reason: merge.reason };

    await this._manager.putGroupConfiguration(group, merge.content);
    await this._audit.record({
      action: AuditAction.AGENT_COLLECTION_BASELINE_APPLIED,
      actor: SYSTEM_ACTOR,
      targetType: AuditTargetType.AGENT_GROUP,
      targetId: group,
      targetLabel: group,
      metadata: {
        baselineVersion: BASELINE_VERSION,
        previous: merge.previous,
        adminPaths:
          extras.linux.watch.length +
          extras.linux.ignore.length +
          extras.windows.watch.length +
          extras.windows.ignore.length,
      },
    });
    return { status: 'updated', group, previous: merge.previous };
  }
}
