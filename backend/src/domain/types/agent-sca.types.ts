// An agent's security configuration assessment (SCA), as Wazuh reports it. The shapes come from
// tests/fixtures/wazuh-sca/README.md.

// Wazuh writes the third value "not applicable"; here it is one token, safe in a URL.
export type ScaResult = 'passed' | 'failed' | 'not_applicable';

// One policy an agent was assessed against (Wazuh's `pass`, `fail`, `invalid`, `total_checks`).
export interface IScaPolicy {
  policyId: string;
  name: string;
  description: string | null;
  // Wazuh gives one string (usually a URL), not a list.
  references: string | null;
  passed: number;
  failed: number;
  notApplicable: number;
  total: number;
  // 0-100: passed / (passed + failed), rounded. Not applicable checks don't count.
  score: number;
  // When the last scan ended (its start when Wazuh has no end). Wazuh reports the same time for
  // both, so there is no duration. Null if it has no time at all.
  lastScanAt: string | null;
}

// One policy's result as SIEMple keeps it, for one scan.
export interface IScaScore {
  policyId: string;
  policyName: string;
  passed: number;
  failed: number;
  notApplicable: number;
  total: number;
  // Null when no check was applicable; 0 would look like a failed policy.
  score: number | null;
  lastScanAt: Date;
}

// A saved result of a policy the agent still has.
export interface ICurrentScaScore extends IScaScore {
  agentId: string;
  checkedAt: Date;
  // Of the same policy's last scan at least a week ago. Null when there is none.
  scoreWeekAgo: number | null;
}

// One point of a policy's score history: the last scan of a day.
export interface IScaScorePoint {
  scanAt: Date;
  score: number;
  passed: number;
  failed: number;
  notApplicable: number;
  total: number;
}

export interface IScaScoreHistory {
  // Oldest first. The first may be from before the requested time: the score that held then.
  points: IScaScorePoint[];
  // When SIEMple last saw the newest point's result, so its score held until then. Null without
  // points.
  checkedAt: Date | null;
}

// The tags one framework gives a check. `framework` is Wazuh's key unchanged ("pci_dss_v4.0");
// `label` is for display.
export interface IScaCompliance {
  framework: string;
  label: string;
  values: string[];
}

// One rule of a check, in Wazuh's rule language ("c:sshd -T -> n:^maxauthtries\s+(\d+) compare <= 4").
export interface IScaRule {
  type: string;
  rule: string;
}

// What the check looked at. A check can have several; each is a plain string as Wazuh gives it.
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
  // How the rules combine: all, any or none.
  condition: string | null;
  result: ScaResult;
  // Why a check was not applicable ("Could not open dir ..."); null for any other result.
  reason: string | null;
  references: string | null;
  compliance: IScaCompliance[];
  rules: IScaRule[];
  targets: IScaTargets;
}
