import type { IScaCheck, IScaPolicy, ScaResult } from '../types/sca.types.ts';

// The same bands as Wazuh's SCA rules 19003 and 19004: under 50 is red, 50 to 79 amber, 80 and up
// green.
export type ScoreBand = 'low' | 'mid' | 'high';

export const scoreBand = (score: number): ScoreBand =>
  score < 50 ? 'low' : score < 80 ? 'mid' : 'high';

export const SCORE_TEXT: Record<ScoreBand, string> = {
  low: 'text-critical',
  mid: 'text-medium',
  high: 'text-success',
};

// A theme variable, so the Meter takes the same color as the text without a raw hex value.
export const SCORE_COLOR: Record<ScoreBand, string> = {
  low: 'var(--color-critical)',
  mid: 'var(--color-medium)',
  high: 'var(--color-success)',
};

export const RESULT_LABEL: Record<ScaResult, string> = {
  passed: 'Passed',
  failed: 'Failed',
  not_applicable: 'N/A',
};

export const policyCount = (policy: IScaPolicy, result: ScaResult | null): number =>
  result === 'passed'
    ? policy.passed
    : result === 'failed'
      ? policy.failed
      : result === 'not_applicable'
        ? policy.notApplicable
        : policy.total;

// The CIS section numbers of a check ("5.1.17"), for the table. Empty when it has none.
export const cisIds = (check: IScaCheck): string[] =>
  check.compliance.find((c) => c.framework === 'cis')?.values ?? [];

// What the check looked at, in the order that is most useful to read.
export const TARGET_LABELS: [keyof IScaCheck['targets'], string][] = [
  ['command', 'Command'],
  ['file', 'File'],
  ['directory', 'Directory'],
  ['registry', 'Registry'],
  ['process', 'Process'],
];

export const CONDITION_TEXT: Record<string, string> = {
  all: 'All of these rules must hold',
  any: 'Any one of these rules is enough',
  none: 'None of these rules may hold',
};

export const isScaResult = (value: string | null): value is ScaResult =>
  value === 'passed' || value === 'failed' || value === 'not_applicable';
