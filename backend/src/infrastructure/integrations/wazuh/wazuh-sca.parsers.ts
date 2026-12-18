import { scaFrameworkLabel } from '../../../domain/constants/sca-frameworks.ts';
import type {
  IScaCheck,
  IScaCompliance,
  IScaPolicy,
  IScaRule,
  IScaTargets,
  ScaResult,
} from '../../../domain/types/agent-sca.types.ts';

// Turns the rows of Wazuh's GET /sca/{id} and GET /sca/{id}/checks/{policy} into SIEMple's
// shapes. What they look like is in tests/fixtures/wazuh-sca/README.md. A row that doesn't have
// what it needs gives null, and the caller drops it.

type Raw = Record<string, unknown>;

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

// Wazuh sends numbers as numbers; a numeric string is accepted too.
const count = (value: unknown): number | null => {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

const isRaw = (value: unknown): value is Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const toScaPolicy = (raw: Raw): IScaPolicy | null => {
  const policyId = text(raw.policy_id);
  const passed = count(raw.pass);
  const failed = count(raw.fail);
  const notApplicable = count(raw.invalid);
  const total = count(raw.total_checks);
  if (!policyId || passed === null || failed === null || notApplicable === null || total === null) {
    return null;
  }
  const assessed = passed + failed;
  // Wazuh's own score is passed / (passed + failed); recomputed only when it is missing.
  const wazuhScore = count(raw.score);
  const score =
    wazuhScore !== null && wazuhScore <= 100
      ? wazuhScore
      : assessed === 0
        ? 0
        : Math.round((passed / assessed) * 100);
  return {
    policyId,
    name: text(raw.name) ?? policyId,
    description: text(raw.description),
    references: text(raw.references),
    passed,
    failed,
    notApplicable,
    total,
    score,
    lastScanAt: text(raw.end_scan) ?? text(raw.start_scan),
  };
};

// Wazuh's value is "not applicable"; "not_applicable" is accepted as well.
const toResult = (value: unknown): ScaResult | null => {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase().replace(/_/g, ' ');
  if (v === 'passed') return 'passed';
  if (v === 'failed') return 'failed';
  if (v === 'not applicable') return 'not_applicable';
  return null;
};

// [{ key: "cis", value: "6.2,6.3" }] -> one entry per framework, values split and trimmed. A
// value that isn't a string (an object, say) is skipped, never flattened.
const toCompliance = (value: unknown): IScaCompliance[] => {
  if (!Array.isArray(value)) return [];
  const byFramework = new Map<string, string[]>();
  for (const entry of value) {
    if (!isRaw(entry) || typeof entry.key !== 'string' || typeof entry.value !== 'string') continue;
    const values = entry.value
      .split(',')
      .map((v) => v.trim())
      .filter((v) => v !== '');
    if (values.length === 0) continue;
    const merged = byFramework.get(entry.key) ?? [];
    for (const v of values) if (!merged.includes(v)) merged.push(v);
    byFramework.set(entry.key, merged);
  }
  return [...byFramework].map(([framework, values]) => ({
    framework,
    label: scaFrameworkLabel(framework),
    values,
  }));
};

const toRules = (value: unknown): IScaRule[] =>
  Array.isArray(value)
    ? value.flatMap((r) =>
        isRaw(r) && typeof r.type === 'string' && typeof r.rule === 'string'
          ? [{ type: r.type, rule: r.rule }]
          : [],
      )
    : [];

const TARGET_KEYS = ['command', 'file', 'directory', 'registry', 'process'] as const;

const toTargets = (raw: Raw): IScaTargets => {
  const targets: IScaTargets = {};
  for (const key of TARGET_KEYS) {
    const v = text(raw[key]);
    if (v) targets[key] = v;
  }
  return targets;
};

export const toScaCheck = (raw: Raw): IScaCheck | null => {
  const id = count(raw.id);
  const policyId = text(raw.policy_id);
  const title = text(raw.title);
  const result = toResult(raw.result);
  if (id === null || !policyId || !title || !result) return null;
  return {
    id,
    policyId,
    title,
    description: text(raw.description),
    rationale: text(raw.rationale),
    remediation: text(raw.remediation),
    condition: text(raw.condition),
    result,
    reason: result === 'not_applicable' ? text(raw.reason) : null,
    references: text(raw.references),
    compliance: toCompliance(raw.compliance),
    rules: toRules(raw.rules),
    targets: toTargets(raw),
  };
};
