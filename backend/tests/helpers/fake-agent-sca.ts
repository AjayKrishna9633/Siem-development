import type {
  IAgentSca,
  IScaCheckQuery,
} from '../../src/application/interfaces/services/agent-sca.interface.ts';
import type { IInventoryPage } from '../../src/domain/types/agent-inventory.types.ts';
import type { IScaCheck, IScaPolicy } from '../../src/domain/types/agent-sca.types.ts';
import { AppError } from '../../src/domain/errors/AppError.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../src/domain/enums/ErrorMessage.ts';

export const makeScaPolicy = (
  policyId: string,
  overrides: Partial<IScaPolicy> = {},
): IScaPolicy => ({
  policyId,
  name: 'CIS Ubuntu Linux 24.04 LTS Benchmark v1.0.0.',
  description: 'Prescriptive guidance for a secure configuration.',
  references: 'https://www.cisecurity.org/cis-benchmarks/',
  passed: 3,
  failed: 1,
  notApplicable: 1,
  total: 5,
  score: 75,
  lastScanAt: '2026-12-18T03:53:27+00:00',
  ...overrides,
});

export const makeScaCheck = (id: number, overrides: Partial<IScaCheck> = {}): IScaCheck => ({
  id,
  policyId: 'cis_ubuntu24-04',
  title: `Ensure check ${id} is configured.`,
  description: 'Describes the setting.',
  rationale: 'Why it matters.',
  remediation: 'Run: chmod 600 /etc/ssh/sshd_config',
  condition: 'all',
  result: 'passed',
  reason: null,
  references: null,
  compliance: [{ framework: 'cis', label: 'CIS', values: ['5.1.1'] }],
  rules: [{ type: 'file', rule: 'f:/etc/ssh/sshd_config -> r:^Protocol' }],
  targets: { file: '/etc/ssh/sshd_config' },
  ...overrides,
});

// Stands in for Wazuh's SCA: policies and checks per agent, and which agents are "unknown".
export class FakeAgentSca implements IAgentSca {
  policies = new Map<string, IScaPolicy[]>();
  // Keyed `${wazuhId}:${policyId}`.
  checks = new Map<string, IScaCheck[]>();
  // Agents Wazuh knows that have no SCA data (never connected).
  empty = new Set<string>();
  down = false;
  lastQuery: IScaCheckQuery | null = null;
  lastPolicyId: string | null = null;

  reset(): void {
    this.policies.clear();
    this.checks.clear();
    this.empty.clear();
    this.down = false;
    this.lastQuery = null;
    this.lastPolicyId = null;
  }

  private known(wazuhId: string): void {
    if (this.down) {
      throw new AppError(
        AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
        ErrorMessage.AGENT_MANAGER_UNAVAILABLE,
      );
    }
    if (!this.policies.has(wazuhId) && !this.empty.has(wazuhId)) {
      throw new AppError(AppErrorCode.AGENT_NOT_FOUND, ErrorMessage.AGENT_NOT_FOUND);
    }
  }

  async listPolicies(wazuhId: string): Promise<IScaPolicy[]> {
    this.known(wazuhId);
    return this.policies.get(wazuhId) ?? [];
  }

  async listChecks(
    wazuhId: string,
    policyId: string,
    query: IScaCheckQuery,
  ): Promise<IInventoryPage<IScaCheck>> {
    this.known(wazuhId);
    if (!(this.policies.get(wazuhId) ?? []).some((p) => p.policyId === policyId)) {
      throw new AppError(AppErrorCode.SCA_POLICY_NOT_FOUND, ErrorMessage.SCA_POLICY_NOT_FOUND);
    }
    this.lastQuery = query;
    this.lastPolicyId = policyId;
    const all = (this.checks.get(`${wazuhId}:${policyId}`) ?? []).filter(
      (c) =>
        (query.id === undefined || c.id === query.id) &&
        (!query.result || c.result === query.result) &&
        (!query.search || c.title.toLowerCase().includes(query.search.toLowerCase())),
    );
    return { items: all.slice(query.offset, query.offset + query.limit), total: all.length };
  }
}
