import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAlertLine, MAX_LINE_BYTES } from '../../src/ingest/alert-parser.ts';

// The checkout may turn the fixture's line endings into CRLF.
const linesOf = (file: string): string[] =>
  readFileSync(new URL(`../fixtures/wazuh-alerts/${file}`, import.meta.url), 'utf8')
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter(Boolean);

const fixtureLines = linesOf('linux.jsonl');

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

describe('parseAlertLine on real Windows logon failures (4625)', () => {
  const [loopback, noAddress] = linesOf('windows.jsonl').map(parseOk);

  it('reads the source IP and users of a failure at the screen', () => {
    expect(loopback).toMatchObject({
      ruleId: '60122',
      location: 'EventChannel',
      srcIp: '127.0.0.1',
      srcUser: 'WIN-LAB01$',
      dstUser: 'WIN-LAB01',
    });
  });

  it('stores no source IP when Windows gave none', () => {
    expect(noAddress).toMatchObject({ ruleId: '60122', srcIp: null, dstUser: 'WIN-LAB01' });
    expect(noAddress?.event).not.toHaveProperty('data.win.eventdata.ipAddress');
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

  it('replaces NUL in keys, which jsonb cannot store either', () => {
    const a = base();
    (a.data as Record<string, unknown>)['user\u0000name'] = 'root';
    const data = parseOk(JSON.stringify(a)).event.data as Record<string, unknown>;
    expect(data['user\uFFFDname']).toBe('root');
    expect(Object.keys(data).join('')).not.toContain('\u0000');
  });

  it('replaces a lone surrogate in a value, which jsonb rejects', () => {
    const a = base();
    a.full_log = 'bad \ud800 byte';
    expect(parseOk(JSON.stringify(a)).event.full_log).toBe('bad \uFFFD byte');
  });

  it('replaces a lone surrogate in a key', () => {
    const a = base();
    (a.data as Record<string, unknown>)['key\udfff'] = 'x';
    const data = parseOk(JSON.stringify(a)).event.data as Record<string, unknown>;
    expect(data['key\uFFFD']).toBe('x');
  });

  it('keeps a valid surrogate pair, such as an emoji', () => {
    const a = base();
    a.full_log = 'ok \u{1F600}';
    expect(parseOk(JSON.stringify(a)).event.full_log).toBe('ok \u{1F600}');
  });

  it('accepts every line of the bad-characters fixture with nothing jsonb refuses', () => {
    const lines = linesOf('bad-characters.jsonl');
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      const stored = JSON.stringify(parseOk(line).event);
      expect(stored).not.toMatch(/\\u0000|\\ud[89a-f][0-9a-f]{2}/i);
    }
  });

  it('cuts long names to their column size', () => {
    const a = base();
    (a.agent as Record<string, unknown>).name = 'n'.repeat(300);
    expect(parseOk(JSON.stringify(a)).agentName).toHaveLength(255);
  });
});

describe('parseAlertLine on Windows event fields', () => {
  const withData = (data: unknown) => parseOk(JSON.stringify({ ...base(), data }));
  const windows = (eventdata: unknown) => withData({ win: { eventdata } });

  it('reads the source IP and both users from eventdata', () => {
    expect(
      windows({ ipAddress: '10.0.0.5', subjectUserName: 'HOST$', targetUserName: 'alice' }),
    ).toMatchObject({ srcIp: '10.0.0.5', srcUser: 'HOST$', dstUser: 'alice' });
  });

  it.each(['-', ' - ', ''])('treats %j as missing', (value) => {
    expect(
      windows({ ipAddress: value, subjectUserName: value, targetUserName: value }),
    ).toMatchObject({ srcIp: null, srcUser: null, dstUser: null });
  });

  it('stores an IPv4 address mapped into IPv6 as IPv4', () => {
    expect(windows({ ipAddress: '::ffff:10.0.0.5' }).srcIp).toBe('10.0.0.5');
    expect(windows({ ipAddress: '::1' }).srcIp).toBe('::1');
  });

  it("prefers the decoder's own fields", () => {
    const row = withData({
      srcip: '192.0.2.1',
      srcuser: 'bob',
      win: { eventdata: { ipAddress: '10.0.0.5', subjectUserName: 'HOST$' } },
    });
    expect(row).toMatchObject({ srcIp: '192.0.2.1', srcUser: 'bob' });
  });

  it('keeps the other fields when the Windows block is malformed', () => {
    expect(withData({ srcip: '192.0.2.1', win: 'x' }).srcIp).toBe('192.0.2.1');
    expect(withData({ srcip: '192.0.2.1', win: { system: {} } }).srcIp).toBe('192.0.2.1');
    expect(windows({ ipAddress: 7, targetUserName: 'alice' })).toMatchObject({
      srcIp: null,
      dstUser: 'alice',
    });
  });
});
