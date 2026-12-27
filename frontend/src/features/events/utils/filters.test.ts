import { describe, expect, it } from 'vitest';
import {
  filtersFromParams,
  filtersToParams,
  hasActiveFilters,
  isEventId,
  mitreUrl,
  rangeError,
  toQuery,
} from './filters.ts';

const NOW = new Date('2026-12-05T12:00:00Z');
const params = (query: string) => new URLSearchParams(query);

describe('event filters in the URL', () => {
  it('defaults to the last 24 hours with nothing else', () => {
    expect(filtersFromParams(params(''))).toEqual({ range: '24h' });
    expect(filtersToParams({ range: '24h' }).toString()).toBe('');
    expect(hasActiveFilters({ range: '24h' })).toBe(false);
  });

  it('reads back what it writes', () => {
    const filters = {
      range: 'custom' as const,
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-02T00:00:00.000Z',
      severity: 'high' as const,
      agentId: '001',
      group: 'sshd',
      q: 'nobody',
    };
    expect(filtersFromParams(filtersToParams(filters))).toEqual(filters);
    expect(hasActiveFilters(filters)).toBe(true);
  });

  it('drops values the API would refuse', () => {
    expect(
      filtersFromParams(
        params('range=1y&severity=low&agent=abc&group=no%20spaces&q=ab&from=2026-01-01'),
      ),
    ).toEqual({ range: '24h' });
    expect(filtersFromParams(params('severity=extreme'))).toEqual({ range: '24h' });
  });
});

describe('toQuery', () => {
  it('starts a preset back from now and leaves the end to the server', () => {
    const query = toQuery({ range: '1h' }, NOW);
    expect(query.from).toBe('2026-12-05T11:00:00.000Z');
    expect(query.to).toBeUndefined();
    expect(toQuery({ range: '7d' }, NOW).from).toBe('2026-11-28T12:00:00.000Z');
  });

  it('sends a severity as the lowest Wazuh level it covers', () => {
    expect(toQuery({ range: '24h', severity: 'medium' }, NOW).minLevel).toBe(7);
    expect(toQuery({ range: '24h', severity: 'high' }, NOW).minLevel).toBe(12);
    expect(toQuery({ range: '24h', severity: 'critical' }, NOW).minLevel).toBe(15);
    expect(toQuery({ range: '24h' }, NOW)).not.toHaveProperty('minLevel');
  });
});

describe('rangeError', () => {
  it('accepts presets and sensible custom ranges', () => {
    expect(rangeError({ range: '30d' }, NOW)).toBeNull();
    expect(rangeError({ range: 'custom', from: '2026-12-01T00:00:00Z' }, NOW)).toBeNull();
  });

  it('refuses a backwards range or one over 90 days', () => {
    expect(
      rangeError(
        { range: 'custom', from: '2026-12-05T12:00:00Z', to: '2026-12-01T00:00:00Z' },
        NOW,
      ),
    ).toMatch(/before its end/);
    expect(rangeError({ range: 'custom', from: '2026-08-01T00:00:00Z' }, NOW)).toMatch(/90 days/);
  });
});

describe('ids and links', () => {
  it('accepts only event ids the API accepts', () => {
    expect(isEventId('42')).toBe(true);
    for (const id of ['0', '-1', 'abc', '1'.repeat(20)]) expect(isEventId(id)).toBe(false);
  });

  it('links MITRE techniques and sub-techniques', () => {
    expect(mitreUrl('T1110')).toBe('https://attack.mitre.org/techniques/T1110/');
    expect(mitreUrl('T1110.001')).toBe('https://attack.mitre.org/techniques/T1110/001/');
    expect(mitreUrl('javascript:alert(1)')).toBeNull();
  });
});
