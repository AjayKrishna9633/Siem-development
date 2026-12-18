import type { IScaCheck, IScaPolicy } from './types/sca.types.ts';

export const makePolicy = (overrides: Partial<IScaPolicy> = {}): IScaPolicy => ({
  policyId: 'cis_ubuntu24-04',
  name: 'CIS Ubuntu Linux 24.04 LTS Benchmark v1.0.0.',
  description: 'Prescriptive guidance for a secure Ubuntu configuration.',
  references: 'https://www.cisecurity.org/cis-benchmarks/',
  passed: 113,
  failed: 113,
  notApplicable: 53,
  total: 279,
  score: 50,
  lastScanAt: '2026-12-18T03:53:27+00:00',
  ...overrides,
});

export const makeCheck = (id: number, overrides: Partial<IScaCheck> = {}): IScaCheck => ({
  id,
  policyId: 'cis_ubuntu24-04',
  title: `Ensure setting ${id} is configured.`,
  description: 'This setting controls how the service behaves.',
  rationale: 'A weak value lets an attacker in.',
  remediation: 'Run the following command:\n# chmod 600 /etc/ssh/sshd_config',
  condition: 'all',
  result: 'failed',
  reason: null,
  references: null,
  compliance: [
    { framework: 'cis', label: 'CIS', values: ['5.1.1', '5.1.2'] },
    { framework: 'mitre_techniques', label: 'MITRE techniques', values: ['T1078', 'T1087'] },
  ],
  rules: [{ type: 'file', rule: 'f:/etc/ssh/sshd_config -> r:^PermitRootLogin\\s+no' }],
  targets: { file: '/etc/ssh/sshd_config', command: 'sshd -T' },
  ...overrides,
});
