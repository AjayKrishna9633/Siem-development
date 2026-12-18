import { describe, expect, it } from 'vitest';
import { cisIds, isScaResult, policyCount, scoreBand } from './sca.ts';
import { makeCheck, makePolicy } from '../test-fixtures.ts';

describe('scoreBand', () => {
  it('uses the thresholds of Wazuh rules 19003 and 19004', () => {
    expect(scoreBand(0)).toBe('low');
    expect(scoreBand(49)).toBe('low');
    expect(scoreBand(50)).toBe('mid');
    expect(scoreBand(79)).toBe('mid');
    expect(scoreBand(80)).toBe('high');
    expect(scoreBand(100)).toBe('high');
  });
});

describe('policyCount', () => {
  it('gives the count the policy reports for each filter', () => {
    const policy = makePolicy({ passed: 1, failed: 2, notApplicable: 3, total: 6 });
    expect(policyCount(policy, null)).toBe(6);
    expect(policyCount(policy, 'passed')).toBe(1);
    expect(policyCount(policy, 'failed')).toBe(2);
    expect(policyCount(policy, 'not_applicable')).toBe(3);
  });
});

describe('cisIds / isScaResult', () => {
  it('reads the CIS section numbers, and is empty without them', () => {
    expect(cisIds(makeCheck(1))).toEqual(['5.1.1', '5.1.2']);
    expect(cisIds(makeCheck(1, { compliance: [] }))).toEqual([]);
  });

  it('knows the three results', () => {
    expect(['passed', 'failed', 'not_applicable'].every(isScaResult)).toBe(true);
    expect(isScaResult('not applicable')).toBe(false);
    expect(isScaResult(null)).toBe(false);
  });
});
