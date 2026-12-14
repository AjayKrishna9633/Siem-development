import { describe, expect, it } from 'vitest';
import {
  describeChange,
  diffLines,
  filtersFromParams,
  filtersToParams,
  formatBytes,
  isFullPath,
  splitPath,
  toQuery,
} from './fim.ts';
import { makeChange } from '../test-fixtures.ts';

const NOW = new Date('2026-12-08T12:00:00Z');

describe('FIM filters in the URL', () => {
  it('defaults to the last 24 hours', () => {
    expect(filtersFromParams(new URLSearchParams())).toEqual({ range: '24h' });
    expect(filtersToParams({ range: '24h' }).toString()).toBe('');
  });

  it('reads back a file or a folder filter', () => {
    const file = {
      range: '7d' as const,
      agentId: '001',
      change: 'deleted' as const,
      path: '/etc/hosts',
      pathMode: 'file' as const,
    };
    expect(filtersFromParams(filtersToParams(file))).toEqual(file);
    expect(filtersToParams(file).get('path')).toBe('/etc/hosts');
    const folder = { range: '24h' as const, path: '/etc/ssh', pathMode: 'folder' as const };
    expect(filtersToParams(folder).get('folder')).toBe('/etc/ssh');
    expect(filtersFromParams(filtersToParams(folder))).toEqual(folder);
  });

  it('drops values the API would refuse', () => {
    expect(
      filtersFromParams(new URLSearchParams('range=1y&agent=x&change=renamed&path=etc/hosts')),
    ).toEqual({
      range: '24h',
    });
  });

  it('sends a folder as folder and a file as path', () => {
    expect(toQuery({ range: '1h', path: '/etc', pathMode: 'folder' }, NOW)).toMatchObject({
      from: '2026-12-08T11:00:00.000Z',
      folder: '/etc',
    });
    expect(toQuery({ range: '1h', path: '/etc/hosts', pathMode: 'file' }, NOW)).toMatchObject({
      path: '/etc/hosts',
    });
  });

  it('accepts Linux and Windows full paths only', () => {
    expect(isFullPath('/etc/ssh')).toBe(true);
    expect(isFullPath('C:\\Windows\\System32')).toBe(true);
    expect(isFullPath('HKEY_LOCAL_MACHINE\\System\\CurrentControlSet')).toBe(true);
    expect(isFullPath('HKEY_LOCAL_MACHINE')).toBe(false);
    expect(isFullPath('etc/ssh')).toBe(false);
    expect(isFullPath('/etc/a\u0001b')).toBe(false);
  });
});

describe('splitPath', () => {
  it('names a file, keeping the end of its folder apart so it survives truncation', () => {
    expect(splitPath('/etc/ssh/sshd_config', null)).toEqual({
      name: 'sshd_config',
      head: '',
      tail: '/etc/ssh',
    });
  });

  it('names a registry value, under the key that holds it', () => {
    expect(splitPath('HKEY_LOCAL_MACHINE\\System\\Services\\W32Time\\Limits', 'High')).toEqual({
      name: 'High',
      head: 'HKEY_LOCAL_MACHINE\\System\\Services',
      tail: '\\W32Time\\Limits',
    });
  });
});

describe('describeChange', () => {
  it('names what changed in words', () => {
    expect(describeChange(makeChange())).toBe('Content');
    expect(describeChange(makeChange({ changedAttributes: ['permission'] }))).toBe('Permissions');
    expect(
      describeChange(makeChange({ changedAttributes: ['uid', 'gid', 'user_name', 'group_name'] })),
    ).toBe('Owner and group');
    expect(describeChange(makeChange({ changedAttributes: ['mtime'] }))).toBe('Modification time');
    expect(describeChange(makeChange({ change: 'added' }))).toBe('Added');
    expect(describeChange(makeChange({ change: 'deleted' }))).toBe('Deleted');
  });
});

describe('diffLines', () => {
  it("marks Wazuh's added, removed and position lines", () => {
    expect(diffLines('3c3\n< old line\n---\n> new line\n')).toEqual([
      { kind: 'hunk', text: '3c3' },
      { kind: 'removed', text: 'old line' },
      { kind: 'hunk', text: '---' },
      { kind: 'added', text: 'new line' },
    ]);
  });
});

describe('formatBytes', () => {
  it('reads like a file manager', () => {
    expect(formatBytes(170)).toBe('170 B');
    expect(formatBytes(3272)).toBe('3.2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
