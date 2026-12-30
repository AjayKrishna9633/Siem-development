// An agent's configuration assessment (Wazuh SCA), as the API returns it.
export type ScaResult = 'passed' | 'failed' | 'not_applicable';

export interface IScaPolicy {
  policyId: string;
  name: string;
  description: string | null;
  references: string | null;
  passed: number;
  failed: number;
  notApplicable: number;
  total: number;
  // 0-100: passed / (passed + failed). Not applicable checks don't count.
  score: number;
  lastScanAt: string | null;
}

export interface IScaCompliance {
  // Wazuh's key, e.g. "pci_dss_v4.0"; `label` is the name to show.
  framework: string;
  label: string;
  values: string[];
}

export interface IScaRule {
  type: string;
  rule: string;
}

export interface IScaTargets {
  command?: string;
  file?: string;
  directory?: string;
  registry?: string;
  process?: string;
}

export interface IScaCheck {
  id: number;
  policyId: string;
  title: string;
  description: string | null;
  rationale: string | null;
  remediation: string | null;
  condition: string | null;
  result: ScaResult;
  // Why a check was not applicable; null for any other result.
  reason: string | null;
  references: string | null;
  compliance: IScaCompliance[];
  rules: IScaRule[];
  targets: IScaTargets;
}

export interface IScaCheckList {
  items: IScaCheck[];
  total: number;
  limit: number;
  offset: number;
}

export interface IScaCheckQuery {
  limit: number;
  offset: number;
  result?: ScaResult;
  search?: string;
  // One check by id, to open a linked check that isn't on the page.
  id?: number;
}

// One day of a policy's score history: that day's last scan.
export interface IScaScorePoint {
  scanAt: string;
  score: number;
  passed: number;
  failed: number;
  notApplicable: number;
  total: number;
}

export interface IScaScoreHistory {
  // Oldest first. The first may be from before the range: the score that held when it began.
  points: IScaScorePoint[];
  // When SIEMple last saw the newest point's result.
  checkedAt: string | null;
}

export const HISTORY_RANGES = { '30d': 30, '90d': 90, '1y': 365 } as const;
export type HistoryRange = keyof typeof HISTORY_RANGES;
