import type { IRulePreview } from '../../../types/use-case/detection-rule.types.ts';
import { iso } from '../../dates.ts';

export interface IRulePreviewDto {
  alertCount: number;
  // Matching events that have a value for the group field. When partial, only those read.
  eventCount: number;
  partial: boolean;
  period: { from: string; to: string };
  // The ones seen last, newest first.
  samples: { groupKey: string; firstSeen: string; lastSeen: string; eventCount: number }[];
}

const isoOf = (micros: number): string => iso(new Date(Math.floor(micros / 1000)));

export const toRulePreviewDto = (preview: IRulePreview): IRulePreviewDto => ({
  alertCount: preview.alertCount,
  eventCount: preview.eventCount,
  partial: preview.partial,
  period: { from: isoOf(preview.from), to: isoOf(preview.to) },
  samples: preview.samples.map(({ groupKey, firstSeen, lastSeen, eventCount }) => ({
    groupKey,
    firstSeen: isoOf(firstSeen),
    lastSeen: isoOf(lastSeen),
    eventCount,
  })),
});
