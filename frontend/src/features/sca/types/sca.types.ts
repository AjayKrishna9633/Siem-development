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
