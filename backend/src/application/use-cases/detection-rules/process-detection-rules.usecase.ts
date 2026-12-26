import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import { RULE_ENGINE } from '../../../domain/constants/detection-rules.ts';
import { AlertSource } from '../../../domain/enums/AlertSource.ts';
import { enabledChannels } from '../../../domain/policies/alert-notification.policy.ts';
import type { AlertChannel, IAlertSettings } from '../../../domain/types/alert.types.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type {
  IRuleBatch,
  IRuleEvaluationRepository,
} from '../../interfaces/repositories/rule-evaluation.repository.interface.ts';
import type { ILogger } from '../../interfaces/services/logger.interface.ts';
import type { IProcessDetectionRulesUseCase } from '../../interfaces/use-cases/detection-rules.interface.ts';
import type { IDetectionRulesResult } from '../../types/use-case/detection-rule.types.ts';
import { queueNewAlertNotification } from '../alerts/queue-new-alert-notification.ts';
import { evaluateRule } from './evaluate-rule.ts';

interface IBatchResult {
  more: boolean;
  recovered: boolean;
  created: number;
  updated: number;
  queued: number;
}

// One run of every enabled rule. A batch's alerts, notifications and cursor commit together, so a
// crash re-reads and nothing counts twice.
@injectable()
export class ProcessDetectionRulesUseCase implements IProcessDetectionRulesUseCase {
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.RuleEvaluationRepository) private readonly _rules: IRuleEvaluationRepository,
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'detection-rules' });
  }

  async execute(): Promise<IDetectionRulesResult> {
    const settings = await this._settings.get();
    const channels = enabledChannels(settings);
    const rules = await this._rules.enabledRules();
    const total: IDetectionRulesResult = {
      rules: rules.length,
      failed: 0,
      alertsCreated: 0,
      alertsUpdated: 0,
      notificationsQueued: 0,
    };
    for (const rule of rules) {
      try {
        await this.run(rule, settings, channels, total);
      } catch (err) {
        total.failed++;
        await this.failed(rule, err);
      }
    }
    return total;
  }

  private async run(
    rule: { id: string; name: string },
    settings: IAlertSettings,
    channels: readonly AlertChannel[],
    total: IDetectionRulesResult,
  ): Promise<void> {
    for (let i = 0; i < RULE_ENGINE.MAX_BATCHES; i++) {
      const result = await this._rules.runBatch((batch) =>
        this.batch(batch, rule.id, settings, channels),
      );
      if (!result) return;
      if (result.recovered) {
        this._logger.info('Detection rule works again', { ruleId: rule.id, ruleName: rule.name });
      }
      total.alertsCreated += result.created;
      total.alertsUpdated += result.updated;
      total.notificationsQueued += result.queued;
      if (!result.more) return;
    }
  }

  private async batch(
    batch: IRuleBatch,
    ruleId: string,
    settings: IAlertSettings,
    channels: readonly AlertChannel[],
  ): Promise<IBatchResult | null> {
    const rule = await batch.lockRule(ruleId);
    if (!rule) return null;
    const recovered = rule.lastError !== null;
    const result: IBatchResult = { more: false, recovered, created: 0, updated: 0, queued: 0 };
    const next = await batch.nextRange(rule);
    if (!next) {
      if (recovered) await batch.finish(rule.id, null, false);
      return result;
    }

    const outcomes = await evaluateRule(batch, rule, next.range, settings.groupWindowMinutes);
    for (const { key, extend, create } of outcomes) {
      for (const { alert, hits } of extend) {
        await batch.extendAlert(rule, alert, hits);
        result.updated++;
      }
      for (const hits of create) {
        const alertId = await batch.createAlert(rule, key, hits);
        result.created++;
        result.queued += await queueNewAlertNotification(
          batch,
          {
            alertId,
            severity: rule.severity,
            cooldownKey: { source: AlertSource.RULE, ruleRef: rule.id, groupKey: key },
          },
          settings,
          channels,
        );
      }
    }
    await batch.finish(rule.id, next.range, result.created > 0);
    return { ...result, more: next.more };
  }

  // The cursor stays, so the rule tries the same rows again next time. Logged only when it starts
  // failing: the saved error says which it is, and outlives a restart.
  private async failed(rule: { id: string; name: string }, err: unknown): Promise<void> {
    const reason = err instanceof Error ? err.message : 'unknown';
    if (await this._rules.saveFailure(rule.id, reason)) {
      this._logger.error('Detection rule failed', {
        ruleId: rule.id,
        ruleName: rule.name,
        reason,
      });
    }
  }
}
