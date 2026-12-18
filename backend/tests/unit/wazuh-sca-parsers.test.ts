import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  toScaCheck,
  toScaPolicy,
} from '../../src/infrastructure/integrations/wazuh/wazuh-sca.parsers.ts';
import { scaFrameworkLabel } from '../../src/domain/constants/sca-frameworks.ts';

// Recorded from a real Wazuh 4.14.10 manager (tests/fixtures/wazuh-sca).
type Row = Record<string, unknown>;
const rows = (name: string): Row[] =>
  (
    JSON.parse(readFileSync(new URL(`../fixtures/wazuh-sca/${name}`, import.meta.url), 'utf8')) as {
      data: { affected_items: Row[] };
    }
  ).data.affected_items;

describe('toScaPolicy', () => {
  it('maps Wazuh pass / fail / invalid / total_checks for every captured policy', () => {
    const cases: [string, string, number, number, number, number, number][] = [
      ['policies-ubuntu.json', 'cis_ubuntu24-04', 113, 113, 53, 279, 50],
      ['policies-windows.json', 'cis_win11_enterprise', 125, 348, 9, 482, 26],
      ['policies-amazon-manager.json', 'cis_amazon_linux_2023', 50, 46, 87, 183, 52],
    ];
    for (const [file, id, passed, failed, notApplicable, total, score] of cases) {
      const policy = toScaPolicy(rows(file)[0] as Row);
      expect(policy).toMatchObject({ policyId: id, passed, failed, notApplicable, total, score });
      // Counts add up, as they did on every captured policy.
      expect(passed + failed + notApplicable).toBe(total);
    }
  });

  it('keeps references as one string and gives only the last scan time', () => {
    const policy = toScaPolicy(rows('policies-ubuntu.json')[0] as Row);
    expect(policy?.references).toBe('https://www.cisecurity.org/cis-benchmarks/');
    expect(policy?.lastScanAt).toBe('2026-12-18T03:53:27+00:00');
    expect(policy).not.toHaveProperty('scanStartedAt');
  });

  it('accepts numbers sent as strings, falls back to the start time, and works the score out', () => {
    const policy = toScaPolicy({
      policy_id: 'p',
      pass: '3',
      fail: '1',
      invalid: '0',
      total_checks: '4',
      start_scan: '2026-12-18T01:00:00+00:00',
      end_scan: null,
    });
    expect(policy).toMatchObject({ passed: 3, failed: 1, total: 4, score: 75, name: 'p' });
    expect(policy?.lastScanAt).toBe('2026-12-18T01:00:00+00:00');
    expect(
      toScaPolicy({ policy_id: 'p', pass: 0, fail: 0, invalid: 5, total_checks: 5 }),
    ).toMatchObject({ score: 0, lastScanAt: null });
  });

  it('drops a row without an id or with unreadable counts', () => {
    expect(toScaPolicy({ pass: 1, fail: 1, invalid: 0, total_checks: 2 })).toBeNull();
    expect(
      toScaPolicy({ policy_id: 'p', pass: 'x', fail: 1, invalid: 0, total_checks: 2 }),
    ).toBeNull();
    expect(
      toScaPolicy({ policy_id: 'p', pass: -1, fail: 1, invalid: 0, total_checks: 2 }),
    ).toBeNull();
  });
});

describe('toScaCheck', () => {
  it('maps a passed and a failed Ubuntu check, with an empty reason as null', () => {
    const parsed = rows('checks-ubuntu.json').map(toScaCheck);
    expect(parsed.every((c) => c !== null)).toBe(true);
    const [first] = parsed;
    expect(first).toMatchObject({
      id: 35500,
      policyId: 'cis_ubuntu24-04',
      result: expect.stringMatching(/^(passed|failed)$/),
      reason: null,
    });
    expect(typeof first?.id).toBe('number');
    expect(new Set(parsed.map((c) => c?.result))).toEqual(new Set(['passed', 'failed']));
  });

  it('turns "not applicable" into not_applicable and keeps the reason', () => {
    const parsed = rows('checks-ubuntu-na.json').map(toScaCheck);
    expect(parsed).toHaveLength(20);
    expect(parsed.every((c) => c?.result === 'not_applicable')).toBe(true);
    expect(parsed.every((c) => typeof c?.reason === 'string' && c.reason !== '')).toBe(true);
    expect(parsed[0]?.reason).toBe("Could not open dir '/etc/dconf/db/gdm.d'");
  });

  it('splits comma-separated compliance values and keeps Wazuh framework keys', () => {
    const na = toScaCheck(rows('checks-ubuntu-na.json')[0] as Row);
    const mitre = na?.compliance.find((c) => c.framework === 'mitre_techniques');
    expect(mitre?.values).toEqual([
      'T1078',
      'T1078.001',
      'T1078.002',
      'T1078.003',
      'T1087',
      'T1087.001',
      'T1087.002',
    ]);
    expect(mitre?.label).toBe('MITRE techniques');
    expect(na?.compliance.find((c) => c.framework === 'cis')).toMatchObject({
      label: 'CIS',
      values: ['1.7.3'],
    });
    // Every key in every fixture comes back exactly as Wazuh wrote it.
    const keys = new Set(
      [...rows('checks-windows.json'), ...rows('checks-ubuntu.json')].flatMap((r) =>
        (r.compliance as { key: string }[]).map((c) => c.key),
      ),
    );
    const parsedKeys = new Set(
      [...rows('checks-windows.json'), ...rows('checks-ubuntu.json')].flatMap(
        (r) => toScaCheck(r)?.compliance.map((c) => c.framework) ?? [],
      ),
    );
    expect(parsedKeys).toEqual(keys);
    expect(parsedKeys).toContain('pci_dss_v3.2.1');
    expect(parsedKeys).toContain('pci_dss_3.2.1');
  });

  it('skips compliance entries it cannot flatten, and merges a repeated framework', () => {
    const check = toScaCheck({
      id: 1,
      policy_id: 'p',
      title: 't',
      result: 'passed',
      compliance: [
        { key: 'cis', value: '1.1, 1.2,' },
        { key: 'cmmc_v2.0', value: { 0: 'AC.L1' } },
        { key: 'cis', value: '1.2,1.3' },
        { key: 'soc_2', value: '' },
        'junk',
      ],
    });
    expect(check?.compliance).toEqual([
      { framework: 'cis', label: 'CIS', values: ['1.1', '1.2', '1.3'] },
    ]);
  });

  it('reads the rules and the targets as plain strings', () => {
    const win = toScaCheck(
      rows('checks-windows.json').find((r) => typeof r.registry === 'string') as Row,
    );
    expect(typeof win?.targets.registry).toBe('string');
    expect(win?.rules.some((r) => r.type === 'registry')).toBe(true);
    const linux = rows('checks-ubuntu-na.json')
      .map(toScaCheck)
      .find((c) => c?.targets.directory);
    expect(linux?.targets.directory).toMatch(/^\//);
    expect(linux?.rules[0]).toEqual({ type: expect.any(String), rule: expect.any(String) });
    // A check with no registry has no `registry` key at all.
    expect(toScaCheck(rows('checks-ubuntu.json')[0] as Row)?.targets).not.toHaveProperty(
      'registry',
    );
  });

  it('keeps remediation text and a missing references as null', () => {
    const [first] = rows('checks-ubuntu.json');
    const check = toScaCheck(first as Row);
    expect(check?.remediation).toBeTruthy();
    expect(check?.condition).toMatch(/^(all|any|none)$/);
    if (first?.references === undefined) expect(check?.references).toBeNull();
  });

  it('drops rows with no id, no title or an unknown result', () => {
    const base = { id: 1, policy_id: 'p', title: 't', result: 'passed' };
    expect(toScaCheck(base)).not.toBeNull();
    expect(toScaCheck({ ...base, id: undefined })).toBeNull();
    expect(toScaCheck({ ...base, id: 'abc' })).toBeNull();
    expect(toScaCheck({ ...base, title: '' })).toBeNull();
    expect(toScaCheck({ ...base, result: '' })).toBeNull();
    expect(toScaCheck({ ...base, result: 'maybe' })).toBeNull();
    expect(toScaCheck({ ...base, result: 'not_applicable' })?.result).toBe('not_applicable');
  });

  it('parses every captured check without dropping one', () => {
    for (const file of [
      'checks-ubuntu.json',
      'checks-ubuntu-failed.json',
      'checks-ubuntu-na.json',
      'checks-search.json',
      'checks-windows.json',
      'checks-windows-disconnected.json',
    ]) {
      const raw = rows(file);
      expect(
        raw.map(toScaCheck).filter((c) => c === null),
        file,
      ).toHaveLength(0);
    }
  });
});

describe('scaFrameworkLabel', () => {
  it('names the frameworks Wazuh sends and returns an unknown key as it is', () => {
    expect(scaFrameworkLabel('nist_sp_800-53')).toBe('NIST SP 800-53');
    expect(scaFrameworkLabel('pci_dss_v4.0')).toBe('PCI DSS v4.0');
    expect(scaFrameworkLabel('some_new_framework')).toBe('some_new_framework');
  });
});
