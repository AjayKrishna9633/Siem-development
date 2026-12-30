import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import { RULE_PREVIEW } from '../../../domain/constants/detection-rules.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import type { IRuleHit } from '../../../domain/types/detection-rule.types.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { IRulePreviewRepository } from '../../interfaces/repositories/rule-preview.repository.interface.ts';
import type { IPreviewDetectionRuleUseCase } from '../../interfaces/use-cases/detection-rules.interface.ts';
import type {
  IPreviewRuleInput,
  IRulePreview,
  IRulePreviewAlert,
} from '../../types/use-case/detection-rule.types.ts';
import { assertPermission } from '../shared/access.ts';
import { evaluateRule } from './evaluate-rule.ts';
import { previewReader } from './preview-reader.ts';
import { assertGoodRule, assertMayWrite, definitionOf } from './rule-access.ts';

// Only a rule's stored alerts are looked up by id, and a preview has none.
const UNSAVED_RULE_ID = '00000000-0000-0000-0000-000000000000';

const toAlert = (groupKey: string, hits: readonly IRuleHit[]): IRulePreviewAlert => {
  const alert = { groupKey, firstSeen: Infinity, lastSeen: -Infinity, eventCount: hits.length };
  for (const { at } of hits) {
    alert.firstSeen = Math.min(alert.firstSeen, at);
    alert.lastSeen = Math.max(alert.lastSeen, at);
  }
  return alert;
};

// What a rule would have raised lately, with the live engine's own logic. Saves nothing.
@injectable()
export class PreviewDetectionRuleUseCase implements IPreviewDetectionRuleUseCase {
  constructor(
    @inject(TYPES.RulePreviewRepository) private readonly _preview: IRulePreviewRepository,
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
  ) {}

  async execute({ actor, definition }: IPreviewRuleInput): Promise<IRulePreview> {
    assertPermission(actor, Permission.RULES_EDIT);
    // Built-in audit rules too: the samples show addresses from the audit log.
    assertMayWrite(actor, definition.source);
    assertGoodRule(definition);
    const rule = { ...definitionOf(definition), id: UNSAVED_RULE_ID };
    const { groupWindowMinutes } = await this._settings.get();
    const { hits, range, from, to, partial } = await this._preview.recentMatches(
      rule,
      RULE_PREVIEW,
    );
    const outcomes = await evaluateRule(previewReader(hits), rule, range, groupWindowMinutes);
    const alerts = outcomes.flatMap(({ key, create }) =>
      create.map((group) => toAlert(key, group)),
    );
    return {
      alertCount: alerts.length,
      eventCount: hits.length,
      partial,
      from,
      to,
      samples: alerts.sort((a, b) => b.lastSeen - a.lastSeen).slice(0, RULE_PREVIEW.SAMPLES),
    };
  }
}
