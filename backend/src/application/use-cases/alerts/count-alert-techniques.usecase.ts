import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { IAlertRepository } from '../../interfaces/repositories/alert.repository.interface.ts';
import type { ICountAlertTechniquesUseCase } from '../../interfaces/use-cases/alerts.interface.ts';
import type { ICountAlertTechniquesInput } from '../../dtos/alerts/request/alert-request.dto.ts';
import type {
  IAlertTechniqueCounts,
  IAlertTechniqueGroup,
} from '../../types/use-case/alert.types.ts';
import { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import {
  currentTechniqueId,
  isSubTechnique,
  mainTechniqueId,
  mainTechniqueIds,
} from '../../../domain/policies/mitre.policy.ts';
import { assertPermission } from '../shared/access.ts';
import { alertFilter } from './alert-filter.ts';

interface ITally {
  count: number;
  severities: Record<AlertSeverity, number>;
  subTechniques: Map<string, number>;
}

const newTally = (): ITally => ({
  count: 0,
  severities: {
    [AlertSeverity.LOW]: 0,
    [AlertSeverity.MEDIUM]: 0,
    [AlertSeverity.HIGH]: 0,
    [AlertSeverity.CRITICAL]: 0,
  },
  subTechniques: new Map(),
});

const byId = ([a]: [string, unknown], [b]: [string, unknown]): number =>
  a < b ? -1 : a > b ? 1 : 0;

// An alert is in one group only, so it can't count twice for a technique.
const countTechniques = (groups: readonly IAlertTechniqueGroup[]): IAlertTechniqueCounts => {
  const tallies = new Map<string, ITally>();
  let total = 0;
  let untagged = 0;
  for (const { mitreIds, severity, count } of groups) {
    total += count;
    if (mitreIds.length === 0) untagged += count;
    for (const id of mainTechniqueIds(mitreIds)) {
      const tally = tallies.get(id) ?? newTally();
      tally.count += count;
      tally.severities[severity] += count;
      tallies.set(id, tally);
    }
    for (const id of new Set(mitreIds.map(currentTechniqueId).filter(isSubTechnique))) {
      const subTechniques = tallies.get(mainTechniqueId(id))?.subTechniques;
      subTechniques?.set(id, (subTechniques.get(id) ?? 0) + count);
    }
  }
  return {
    total,
    untagged,
    techniques: [...tallies].sort(byId).map(([id, { subTechniques, ...tally }]) => ({
      id,
      ...tally,
      subTechniques: [...subTechniques].sort(byId).map(([subId, count]) => ({ id: subId, count })),
    })),
  };
};

// For the MITRE matrix: alerts per main technique, under the ids in use now.
@injectable()
export class CountAlertTechniquesUseCase implements ICountAlertTechniquesUseCase {
  constructor(
    @inject(TYPES.AlertRepository) private readonly _alerts: IAlertRepository,
    @inject(TYPES.Clock) private readonly _clock: IClock,
  ) {}

  async execute({ actor, query }: ICountAlertTechniquesInput): Promise<IAlertTechniqueCounts> {
    assertPermission(actor, Permission.ALERTS_VIEW);
    const filter = alertFilter(query, actor, this._clock.now());
    return countTechniques(await this._alerts.countByTechniques(filter));
  }
}
