import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  diffEvidenceOf,
  diffStateOf,
  isLinuxDiffPath,
  whodataStateOf,
  type IFimContentChange,
} from '../../src/domain/policies/fim-capabilities.policy.ts';
import type { IFimWatchedPath } from '../../src/domain/types/agent-fim.types.ts';

// The live settings of the lab agents (Wazuh 4.14.10, no auditd), as the adapter reads them.
const watchedFrom = (name: string): IFimWatchedPath[] => {
  const body = JSON.parse(
    readFileSync(new URL(`../fixtures/wazuh-syscheck/${name}`, import.meta.url), 'utf8'),
  ) as { data: { syscheck: { directories: { dir: string; opts: string[] }[] } } };
  return body.data.syscheck.directories.map((d) => ({ path: d.dir, options: d.opts }));
};

const withWhodata = (watched: IFimWatchedPath[]): IFimWatchedPath[] =>
  watched.map((entry) =>
    entry.options.includes('realtime')
      ? {
          ...entry,
          options: [...entry.options.filter((o) => o !== 'realtime'), 'check_whodata'],
        }
      : entry,
  );

describe('whodataStateOf', () => {
  it('sees the switch to real time on agents without auditd (lab: Ubuntu and Rocky)', () => {
    expect(whodataStateOf(watchedFrom('linux-deb-config-whodata-fallback.json'), 'linux')).toBe(
      'fallback',
    );
    expect(whodataStateOf(watchedFrom('linux-rpm-config-whodata-fallback.json'), 'linux')).toBe(
      'fallback',
    );
  });

  it('is active when the baseline paths have whodata', () => {
    const watched = withWhodata(watchedFrom('linux-deb-config-whodata-fallback.json'));
    expect(whodataStateOf(watched, 'linux')).toBe('active');
  });

  it('is fallback when only some paths lost whodata (Wazuh 6619)', () => {
    const watched = withWhodata(watchedFrom('linux-deb-config-whodata-fallback.json')).map(
      (entry) =>
        entry.path === '/var/spool/cron'
          ? { ...entry, options: ['realtime', 'report_changes'] }
          : entry,
    );
    expect(whodataStateOf(watched, 'linux')).toBe('fallback');
  });

  it('is unknown when the agent is not connected or has no baseline yet', () => {
    expect(whodataStateOf(null, 'linux')).toBe('unknown');
    expect(whodataStateOf([{ path: '/bin', options: ['check_md5sum'] }], 'linux')).toBe('unknown');
    // The agent's own realtime paths (not the baseline's) say nothing about whodata.
    expect(whodataStateOf([{ path: '/srv/app', options: ['realtime'] }], 'linux')).toBe('unknown');
  });

  it('matches Windows paths by their ending, whatever %WINDIR% became', () => {
    const windows = (options: string[]): IFimWatchedPath[] => [
      { path: 'C:\\Windows\\System32\\drivers\\etc', options },
      { path: 'c:\\windows\\system32\\tasks', options },
    ];
    expect(whodataStateOf(windows(['check_whodata', 'report_changes']), 'windows')).toBe('active');
    expect(whodataStateOf(windows(['realtime']), 'windows')).toBe('fallback');
  });
});

describe('isLinuxDiffPath', () => {
  it('follows the most specific baseline entry', () => {
    expect(isLinuxDiffPath('/etc/crontab')).toBe(true);
    expect(isLinuxDiffPath('/etc/ssh/sshd_config')).toBe(true);
    expect(isLinuxDiffPath('/etc/ssh/sshd_config.d/50-cloud.conf')).toBe(true);
    expect(isLinuxDiffPath('/var/spool/cron/crontabs/root')).toBe(true);
    expect(isLinuxDiffPath('/home/alice/.ssh/authorized_keys')).toBe(true);
    // /etc itself and ~/.ssh are watched without diffs.
    expect(isLinuxDiffPath('/etc/hostname')).toBe(false);
    expect(isLinuxDiffPath('/home/alice/.ssh/known_hosts')).toBe(false);
    // A path that only starts with the same letters isn't inside it.
    expect(isLinuxDiffPath('/etc/crontab.bak')).toBe(false);
    expect(isLinuxDiffPath('/opt/app.conf')).toBe(false);
  });
});

const change = (overrides: Partial<IFimContentChange> = {}): IFimContentChange => ({
  eventTime: '2026-12-11T15:09:25.000Z',
  path: '/etc/crontab',
  changedAttributes: ['size', 'mtime', 'md5', 'sha1', 'sha256'],
  hasDiff: false,
  ...overrides,
});

describe('diffEvidenceOf', () => {
  it('takes the newest content change on a diffs path', () => {
    expect(
      diffEvidenceOf([
        change({ path: '/etc/hostname' }),
        change({ changedAttributes: ['permission'] }),
        change({ eventTime: '2026-12-11T15:00:00.000Z', path: '/etc/sudoers' }),
        change({ eventTime: '2026-12-10T00:00:00.000Z', hasDiff: true }),
      ]),
    ).toEqual({ failed: true, eventTime: '2026-12-11T15:00:00.000Z', path: '/etc/sudoers' });
  });

  it('counts a change that came with its lines as working', () => {
    expect(diffEvidenceOf([change({ hasDiff: true })])).toMatchObject({ failed: false });
  });

  it('is null without such a change', () => {
    expect(diffEvidenceOf([])).toBeNull();
    expect(diffEvidenceOf([change({ path: '/etc/hostname' })])).toBeNull();
  });
});

describe('diffStateOf', () => {
  const failed = { failed: true, eventTime: 't', path: '/etc/crontab' };
  const worked = { ...failed, failed: false };

  it('trusts evidence over the package list', () => {
    expect(diffStateOf({ family: 'linux', evidence: failed, diffutilsInstalled: true })).toBe(
      'failing',
    );
    expect(diffStateOf({ family: 'linux', evidence: worked, diffutilsInstalled: false })).toBe(
      'ok',
    );
  });

  it('falls back to the package list, then to unknown', () => {
    expect(diffStateOf({ family: 'linux', evidence: null, diffutilsInstalled: false })).toBe(
      'not-installed',
    );
    expect(diffStateOf({ family: 'linux', evidence: null, diffutilsInstalled: true })).toBe('ok');
    expect(diffStateOf({ family: 'linux', evidence: null, diffutilsInstalled: null })).toBe(
      'unknown',
    );
  });

  it('never warns on Windows or macOS, which have their own diff', () => {
    for (const family of ['windows', 'macos'] as const) {
      expect(diffStateOf({ family, evidence: failed, diffutilsInstalled: false })).toBe('ok');
    }
  });
});
