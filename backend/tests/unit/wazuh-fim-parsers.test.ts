import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFimAlert } from '../../src/infrastructure/integrations/wazuh/wazuh-fim.parsers.ts';

type Alert = Record<string, unknown> & { syscheck: Record<string, unknown> };

// The 8 real FIM alerts (the checkout may give them CRLF line endings).
const alerts = readFileSync(
  new URL('../fixtures/wazuh-alerts/fim-linux.jsonl', import.meta.url),
  'utf8',
)
  .split('\n')
  .map((l) => l.replace(/\r$/, ''))
  .filter(Boolean)
  .map((l) => JSON.parse(l) as Alert);

const find = (predicate: (s: Record<string, unknown>) => boolean): Alert => {
  const alert = alerts.find((a) => predicate(a.syscheck));
  if (!alert) throw new Error('fixture not found');
  return alert;
};
const parsed = (alert: Alert) => {
  const result = parseFimAlert(alert);
  if (!result) throw new Error('expected a FIM change');
  return result;
};
const attrs = (s: Record<string, unknown>) => (s.changed_attributes as string[] | undefined) ?? [];

describe('parseFimAlert on real Wazuh alerts', () => {
  it('reads every fixture', () => {
    expect(alerts).toHaveLength(8);
    for (const alert of alerts) parsed(alert);
  });

  it('gives a content change its old and new size and hashes, and the diff', () => {
    const fim = parsed(
      find((s) => s.path === '/etc/siemple-fim-diff/app.conf' && attrs(s).includes('size')),
    );
    expect(fim).toMatchObject({
      path: '/etc/siemple-fim-diff/app.conf',
      change: 'modified',
      mode: 'realtime',
      changedAttributes: ['size', 'mtime', 'md5', 'sha1', 'sha256'],
      diff: { kind: 'diff', text: expect.stringContaining('> a=2') },
      who: null,
    });
    expect(Object.keys(fim.before).sort()).toEqual(['md5', 'mtime', 'sha1', 'sha256', 'size']);
    expect(fim.before.size).toBe(4);
    expect(fim.after.size).toBe(8);
    expect(fim.after.permissions).toBe('rw-r--r--');
  });

  it('marks content that was never sent (nodiff) as withheld', () => {
    const fim = parsed(find((s) => s.path === '/etc/siemple-fim-diff/secret.conf'));
    expect(fim.diff).toEqual({ kind: 'withheld' });
    expect(fim.valueName).toBeNull();
    expect(JSON.stringify(fim)).not.toContain('rotated');
  });

  it('shows a permission change, with no content change', () => {
    const fim = parsed(find((s) => attrs(s).includes('permission')));
    expect(fim.before).toEqual({ permissions: 'rw-r--r--' });
    expect(fim.after.permissions).toBe('rw-------');
    expect(fim.diff).toEqual({ kind: 'metadata-only' });
  });

  it('shows an owner and group change', () => {
    const fim = parsed(find((s) => attrs(s).includes('uid')));
    expect(fim.before).toEqual({ uid: '0', user: 'root', gid: '0', group: 'root' });
    expect(fim.after).toMatchObject({
      uid: '65534',
      user: 'nobody',
      gid: '65534',
      group: 'nogroup',
    });
  });

  it('gives an added file its state, and a deleted file its last state', () => {
    const added = parsed(find((s) => s.event === 'added'));
    expect(added).toMatchObject({ change: 'added', before: {}, diff: null });
    expect(added.after.sha256).toMatch(/^[0-9a-f]{64}$/);
    const deleted = parsed(find((s) => s.event === 'deleted'));
    expect(deleted).toMatchObject({ change: 'deleted', before: {} });
    expect(deleted.after.sha256).toBe(added.after.sha256);
  });

  it('has no diff where content is not recorded', () => {
    const fim = parsed(find((s) => s.path === '/etc/siemple-fim-wd/watched.txt'));
    expect(fim.diff).toBeNull();
    expect(fim.who).toBeNull();
  });
});

describe('parseFimAlert on shapes not seen in the lab yet', () => {
  const base = alerts[0] as Alert;
  const withSyscheck = (extra: Record<string, unknown>) => ({
    ...base,
    syscheck: { ...base.syscheck, ...extra },
  });

  it('reads who changed a file on Linux with auditd', () => {
    const fim = parsed(
      withSyscheck({
        mode: 'whodata',
        audit: {
          user: { id: '0', name: 'root' },
          login_user: { id: '1000', name: 'alice' },
          effective_user: { id: '0', name: 'root' },
          process: { id: '2314', name: '/usr/bin/vim', ppid: '2201' },
        },
      }),
    );
    expect(fim.who).toEqual({
      user: 'root',
      loginUser: 'alice',
      process: '/usr/bin/vim',
      processId: 2314,
    });
    expect(fim.mode).toBe('whodata');
  });

  it('reads who changed a file on Windows', () => {
    const fim = parsed(
      withSyscheck({
        audit: {
          user: { id: 'S-1-5-21-1-1001', name: 'labuser' },
          process: { id: '4321', name: 'C:\\Windows\\notepad.exe' },
        },
      }),
    );
    expect(fim.who).toEqual({
      user: 'labuser',
      loginUser: null,
      process: 'C:\\Windows\\notepad.exe',
      processId: 4321,
    });
  });

  it('keeps an unexpected note from Wazuh as text', () => {
    expect(parsed(withSyscheck({ diff: 'Unable to compute differences' })).diff).toEqual({
      kind: 'other',
      text: 'Unable to compute differences',
    });
  });

  it('refuses alerts that are not FIM changes', () => {
    expect(parseFimAlert({ rule: { id: '5712' } })).toBeNull();
    expect(parseFimAlert(withSyscheck({ event: 'renamed' }))).toBeNull();
    expect(parseFimAlert(withSyscheck({ path: '' }))).toBeNull();
  });
});

describe('registry value changes', () => {
  it('keeps the value name, which the path alone does not carry', () => {
    const path = 'HKEY_LOCAL_MACHINE\\System\\Services\\W32Time';
    const syscheck = { path, value_name: 'SecureTimeHigh', event: 'modified' };
    expect(parseFimAlert({ syscheck })?.valueName).toBe('SecureTimeHigh');
  });
});
