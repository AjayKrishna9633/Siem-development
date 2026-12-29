import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { mainTechniqueIds } from '../../../domain/policies/mitre.policy.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { IDetectionRuleRepository } from '../../interfaces/repositories/detection-rule.repository.interface.ts';
import type {
  IWazuhRule,
  IWazuhRuleset,
} from '../../interfaces/services/wazuh-ruleset.interface.ts';
import type { IGetRuleCoverageUseCase } from '../../interfaces/use-cases/detection-rules.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type {
  IRuleCoverage,
  ITechniqueCoverage,
} from '../../types/use-case/detection-rule.types.ts';
import { assertPermission } from '../shared/access.ts';

// For the MITRE page: which techniques the rules look for, under the ids in use now.
@injectable()
export class GetRuleCoverageUseCase implements IGetRuleCoverageUseCase {
  constructor(
    @inject(TYPES.DetectionRuleRepository) private readonly _rules: IDetectionRuleRepository,
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.WazuhRuleset) private readonly _wazuh: IWazuhRuleset,
  ) {}

  async execute({ actor }: { actor: IActor }): Promise<IRuleCoverage> {
    assertPermission(actor, Permission.ALERTS_VIEW);
    const [own, { minLevel }, wazuh] = await Promise.all([
      this._rules.list(false),
      this._settings.get(),
      this.wazuhRules(),
    ]);

    const techniques = new Map<string, ITechniqueCoverage>();
    const coverageOf = (id: string): ITechniqueCoverage => {
      const known = techniques.get(id);
      if (known) return known;
      const added = { id, rules: [], wazuh: wazuh && { alerting: 0, eventsOnly: 0 } };
      techniques.set(id, added);
      return added;
    };
    for (const { id, name, enabled, mitreIds } of own) {
      for (const technique of mainTechniqueIds(mitreIds)) {
        coverageOf(technique).rules.push({ id, name, enabled });
      }
    }
    for (const { level, mitreIds } of wazuh ?? []) {
      for (const technique of mainTechniqueIds(mitreIds)) {
        const counts = coverageOf(technique).wazuh;
        if (counts) counts[level >= minLevel ? 'alerting' : 'eventsOnly'] += 1;
      }
    }
    return {
      alertLevel: minLevel,
      wazuhAvailable: wazuh !== null,
      techniques: [...techniques.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
    };
  }

  // Null when Wazuh doesn't answer: SIEMple's own rules are still worth showing.
  private async wazuhRules(): Promise<IWazuhRule[] | null> {
    try {
      return await this._wazuh.listTechniqueRules();
    } catch (err) {
      if (err instanceof AppError && err.code === AppErrorCode.AGENT_MANAGER_UNAVAILABLE) {
        return null;
      }
      throw err;
    }
  }
}
