import { describe, expect, it } from 'vitest';
import type { IUser, Permission } from '@/features/auth';
import { filtersFromParams, filtersToParams, toQuery } from './filters.ts';
import { canEscalate, canSetStatus, canWork, nextStatuses } from './workflow.ts';
import type { IAlert } from '../types/alert.types.ts';

const user = (permissions: Permission[]): IUser => ({
  id: 'u1',
  email: 'a@example.com',
  username: 'a',
  role: 't1_analyst',
  permissions,
});
const T1: Permission[] = ['alerts.view', 'alerts.triage', 'alerts.close_fp'];
const T2: Permission[] = [...T1, 'alerts.work_escalated'];
const alert = (patch: Partial<IAlert> = {}) =>
  ({ status: 'new', escalated: false, ...patch }) as IAlert;

describe('alert filters', () => {
  it('defaults to open alerts active in the last 30 days', () => {
    const now = new Date('2026-12-12T12:00:00Z');
    const filters = filtersFromParams(new URLSearchParams());
    expect(filtersToParams(filters).toString()).toBe('');
    const query = toQuery(filters, now);
    expect(query.status).toBeUndefined();
    expect(query.from).toBe('2026-11-12T12:00:00.000Z');
    expect(query).not.toHaveProperty('to');
  });

  it('round-trips the URL and drops what is not valid', () => {
    const params = new URLSearchParams(
      'status=closed&severity=high&agent=001&owner=mine&escalated=true&technique=T1110.001&rule=5e1f0000-0000-4000-8000-000000000002&range=7d',
    );
    const filters = filtersFromParams(params);
    expect(filtersToParams(filters).toString()).toBe(params.toString());
    expect(toQuery(filters, new Date())).toMatchObject({
      status: 'resolved,false_positive',
      severity: 'high',
      agentId: '001',
      mine: true,
      escalated: true,
      mitre: 'T1110.001',
      rule: '5e1f0000-0000-4000-8000-000000000002',
    });
    const junk = filtersFromParams(
      new URLSearchParams('status=done&severity=x&agent=../1&owner=me&technique=brute&rule=5712'),
    );
    expect(filtersToParams(junk).toString()).toBe('');
  });

  it('lowercases a rule id, as the API writes it', () => {
    const filters = filtersFromParams(
      new URLSearchParams('rule=5E1F0000-0000-4000-8000-00000000000A'),
    );
    expect(filters.ruleId).toBe('5e1f0000-0000-4000-8000-00000000000a');
  });
});

describe('alert workflow', () => {
  it('moves forward only and reopens to investigating', () => {
    expect(nextStatuses('new')).toEqual([
      'acknowledged',
      'investigating',
      'resolved',
      'false_positive',
    ]);
    expect(nextStatuses('investigating')).toEqual(['resolved', 'false_positive']);
    expect(nextStatuses('resolved')).toEqual(['investigating']);
    expect(nextStatuses('false_positive')).toEqual(['investigating']);
  });

  it('keeps Tier 1 off escalated alerts, but lets them escalate', () => {
    expect(canWork(user(T1), alert())).toBe(true);
    expect(canWork(user(T1), alert({ escalated: true }))).toBe(false);
    expect(canWork(user(T2), alert({ escalated: true }))).toBe(true);
    expect(canEscalate(user(T1), alert())).toBe(true);
    expect(canEscalate(user(T1), alert({ escalated: true }))).toBe(false);
    expect(canEscalate(user(T1), alert({ status: 'resolved' }))).toBe(false);
    expect(canWork(user(['alerts.view']), alert())).toBe(false);
  });

  it('needs close_fp for a false positive', () => {
    expect(canSetStatus(user(['alerts.triage']), alert(), 'false_positive')).toBe(false);
    expect(canSetStatus(user(['alerts.triage']), alert(), 'resolved')).toBe(true);
  });
});
