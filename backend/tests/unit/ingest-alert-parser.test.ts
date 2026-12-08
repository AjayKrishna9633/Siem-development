import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAlertLine, MAX_LINE_BYTES } from '../../src/ingest/alert-parser.ts';

// The checkout may turn the fixture's line endings into CRLF.
const fixtureLines = readFileSync(
  new URL('../fixtures/wazuh-alerts/linux.jsonl', import.meta.url),
  'utf8',
)
  .split('\n')
  .map((l) => l.replace(/\r$/, ''))
  .filter(Boolean);

const byRule = (ruleId: string) => {
  const line = fixtureLines.find(
    (l) => (JSON.parse(l) as { rule: { id: string } }).rule.id === ruleId,
  );
  if (!line) throw new Error(`no fixture for rule ${ruleId}`);
  return line;
};

const parseOk = (line: string) => {
  const result = parseAlertLine(line);
  if (!result.ok) throw new Error(`expected a row, got: ${result.reason}`);
  return result.row;
};

const base = () => JSON.parse(byRule('5712')) as Record<string, unknown>;
const reason = (alert: unknown) => {
  const result = parseAlertLine(JSON.stringify(alert));
  return result.ok ? 'ok' : result.reason;
};

describe('parseAlertLine on real alerts', () => {
  it('accepts every fixture line', () => {
    expect(fixtureLines.length).toBe(36);
    for (const line of fixtureLines) parseOk(line);
  });

  it('maps the brute-force alert to its columns', () => {
    const row = parseOk(byRule('5712'));
    expect(row).toMatchObject({
      alertId: '1796470071.562411',
      ruleId: '5712',
      ruleLevel: 10,
      ruleDescription: 'sshd: brute force trying to get access to the system. Non existent user.',
      ruleGroups: ['syslog', 'sshd', 'authentication_failures'],
      mitreIds: ['T1110'],
      mitreTactics: ['Credential Access'],
      agentId: '001',
      agentName: 'inv-ubuntu',
      agentIp: '172.22.0.7',
      managerName: 'wazuh-manager',
      decoder: 'sshd',
      location: '/var/log/auth.log',
      srcIp: '127.0.0.1',
      srcUser: 'nobody8',
      dstUser: null,
    });
    expect(row.eventTime.toISOString()).toBe('2026-12-05T11:27:51.881Z');
    // The whole alert is kept, including what has no column.
    expect(row.event).toHaveProperty('previous_output');
  });

  it('keeps alerts without a description or agent IP (rule 11)', () => {
    const row = parseOk(byRule('11'));
    expect(row.ruleDescription).toBeNull();
    expect(row.agentIp).toBeNull();
    expect(row.ruleGroups).toEqual(['stats']);
  });

  it('keeps SCA alerts, which have no full_log', () => {
    const row = parseOk(byRule('19004'));
    expect(row.event).not.toHaveProperty('full_log');
    expect(row.ruleLevel).toBe(7);
  });
});

describe('parseAlertLine on bad input', () => {
  it('rejects lines that are not alerts', () => {
    expect(parseAlertLine('{"timestamp":').ok).toBe(false);
    expect(reason([1, 2])).toBe('not a JSON object');
    expect(reason(null)).toBe('not a JSON object');
    const noAgent = base();
    delete noAgent.agent;
    expect(reason(noAgent)).toBe('invalid agent');
  });

  it('rejects out-of-range levels and ids too long for their columns', () => {
    const a = base();
    (a.rule as Record<string, unknown>).level = 17;
    expect(reason(a)).toBe('invalid rule.level');
    const b = base();
    (b.agent as Record<string, unknown>).id = 'x'.repeat(17);
    expect(reason(b)).toBe('invalid agent.id');
    const c = base();
    c.id = 'x'.repeat(65);
    expect(reason(c)).toBe('invalid id');
  });

  it('rejects a timestamp that is not a date', () => {
    const a = base();
    a.timestamp = 'yesterday-ish';
    expect(reason(a)).toBe('invalid timestamp');
  });

  it('rejects very long lines without parsing them', () => {
    expect(reason({ ...base(), full_log: 'x'.repeat(MAX_LINE_BYTES) })).toBe('line too long');
  });

  it('accepts a numeric rule id, and ignores wrongly typed optional fields', () => {
    const a = base();
    (a.rule as Record<string, unknown>).id = 5712;
    (a.rule as Record<string, unknown>).groups = 'not-a-list';
    (a.data as Record<string, unknown>).srcip = ['10.0.0.1'];
    const result = parseAlertLine(JSON.stringify(a));
    expect(result.ok && result.row.ruleId).toBe('5712');
    expect(result.ok && result.row.ruleGroups).toEqual([]);
    expect(result.ok && result.row.srcIp).toBeNull();
  });

  it('replaces NUL characters, which Postgres cannot store', () => {
    const a = base();
    a.full_log = 'before\u0000after';
    const row = parseOk(JSON.stringify(a));
    expect(row.event.full_log).toBe('before�after');
  });

  it('cuts long names to their column size', () => {
    const a = base();
    (a.agent as Record<string, unknown>).name = 'n'.repeat(300);
    expect(parseOk(JSON.stringify(a)).agentName).toHaveLength(255);
  });
});
