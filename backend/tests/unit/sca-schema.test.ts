import { describe, expect, it } from 'vitest';
import {
  scaChecksParamsSchema,
  scaChecksQuerySchema,
  scaHistoryQuerySchema,
} from '../../src/presentation/validators/sca.schema.ts';

describe('scaChecksParamsSchema', () => {
  it('takes a Wazuh agent id and a Wazuh policy id', () => {
    expect(scaChecksParamsSchema.parse({ id: '006', policyId: 'cis_ubuntu24-04' })).toEqual({
      id: '006',
      policyId: 'cis_ubuntu24-04',
    });
    expect(scaChecksParamsSchema.safeParse({ id: '004', policyId: 'a.b_c-1' }).success).toBe(true);
  });

  it('refuses a policy id that could change the Wazuh URL', () => {
    for (const policyId of ['../x', 'a/b', 'a b', 'a%2Fb', 'x'.repeat(65), 'é']) {
      expect(scaChecksParamsSchema.safeParse({ id: '006', policyId }).success, policyId).toBe(
        false,
      );
    }
    expect(scaChecksParamsSchema.safeParse({ id: 'abc', policyId: 'p' }).success).toBe(false);
  });
});

describe('scaChecksQuerySchema', () => {
  it('defaults like the inventory tabs', () => {
    expect(scaChecksQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
  });

  it('accepts the three results, and an empty result means no filter', () => {
    for (const result of ['passed', 'failed', 'not_applicable']) {
      expect(scaChecksQuerySchema.parse({ result }).result).toBe(result);
    }
    expect(scaChecksQuerySchema.parse({ result: '' }).result).toBeUndefined();
  });

  it('refuses a result Wazuh would answer with an empty list', () => {
    for (const result of ['not applicable', 'invalid', 'PASSED', 'bogus']) {
      expect(scaChecksQuerySchema.safeParse({ result }).success, result).toBe(false);
    }
  });

  it('takes one check id, and refuses anything that is not a whole number', () => {
    expect(scaChecksQuerySchema.parse({ id: '35520' }).id).toBe(35520);
    expect(scaChecksQuerySchema.parse({ id: '' }).id).toBeUndefined();
    for (const id of ['abc', '1.5', '-1', '1 or 1=1', '99999999999']) {
      expect(scaChecksQuerySchema.safeParse({ id }).success, id).toBe(false);
    }
  });

  it('keeps paging inside what the app allows', () => {
    expect(scaChecksQuerySchema.parse({ limit: '100', offset: '40' })).toMatchObject({
      limit: 100,
      offset: 40,
    });
    for (const q of [{ limit: '101' }, { limit: '0' }, { limit: 'x' }, { offset: '-1' }]) {
      expect(scaChecksQuerySchema.safeParse(q).success, JSON.stringify(q)).toBe(false);
    }
  });

  it('trims search and refuses what Wazuh would misread', () => {
    expect(scaChecksQuerySchema.parse({ search: '  ssh ' }).search).toBe('ssh');
    expect(scaChecksQuerySchema.parse({ search: '   ' }).search).toBeUndefined();
    for (const search of ['-ssh', 'a;b', 'a%b', 'x'.repeat(101)]) {
      expect(scaChecksQuerySchema.safeParse({ search }).success, search).toBe(false);
    }
  });
});

describe('scaHistoryQuerySchema', () => {
  it('takes 30, 90 or 365 days, 90 by default', () => {
    expect(scaHistoryQuerySchema.parse({})).toEqual({ days: 90 });
    for (const days of [30, 90, 365]) {
      expect(scaHistoryQuerySchema.parse({ days: String(days) })).toEqual({ days });
    }
    for (const days of ['', '7', '31', '-90', '1e2', 'x']) {
      expect(scaHistoryQuerySchema.safeParse({ days }).success, days).toBe(false);
    }
  });
});
