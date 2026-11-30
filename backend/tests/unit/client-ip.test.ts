import { describe, expect, it } from 'vitest';
import type { Request } from 'express';
import { normalizeClientIp } from '../../src/domain/policies/client-ip.policy.ts';
import { requestContextFrom } from '../../src/presentation/http/request-context.ts';
import { parseDefaultGateway } from '../../src/enroll/gateway.ts';

describe('client IPs in the audit log', () => {
  it.each([
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['::FFFF:10.0.0.5', '10.0.0.5'],
    ['203.0.113.7', '203.0.113.7'],
    ['::1', '::1'],
    ['2001:db8::1', '2001:db8::1'],
    ['::ffff:abcd', '::ffff:abcd'],
  ])('stores %s as %s', (raw, stored) => {
    expect(normalizeClientIp(raw)).toBe(stored);
  });

  it('stores nothing when there is no address', () => {
    expect(normalizeClientIp(undefined)).toBeNull();
    expect(normalizeClientIp('')).toBeNull();
  });

  it('is what the API records for each request too', () => {
    const req = { ip: '::ffff:192.168.1.50', get: () => 'curl/8.5.0' } as unknown as Request;
    expect(requestContextFrom(req)).toEqual({ ip: '192.168.1.50', userAgent: 'curl/8.5.0' });
  });
});

describe("the enrollment container's default gateway", () => {
  // From a real container: eth0 on the published network, eth1 on the internal one.
  const ROUTES = [
    'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT',
    'eth0\t00000000\t010018AC\t0003\t0\t0\t0\t00000000\t0\t0\t0',
    'eth0\t000018AC\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0',
    'eth1\t000017AC\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0',
  ].join('\n');

  it('reads the default route, written little-endian', () => {
    expect(parseDefaultGateway(ROUTES)).toBe('172.24.0.1');
  });

  it('has none on a network with no route out', () => {
    expect(
      parseDefaultGateway(
        ROUTES.split('\n')
          .filter((l) => !l.startsWith('eth0\t00000000'))
          .join('\n'),
      ),
    ).toBeNull();
    expect(parseDefaultGateway('')).toBeNull();
  });
});
