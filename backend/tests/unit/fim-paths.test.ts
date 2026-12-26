import { describe, expect, it } from 'vitest';
import {
  fimExtrasProblems,
  fimPathProblem,
  normalizeFimPath,
  usableFimExtras,
} from '../../src/domain/policies/fim-paths.policy.ts';
import {
  buildBaselineBlock,
  mergeBaseline,
} from '../../src/domain/policies/collection-baseline.policy.ts';
import { emptyFimExtras, type FimExtras } from '../../src/domain/types/fim-settings.types.ts';
import {
  FIM_EXTRAS_LIMIT,
  FIM_MESSAGES,
  FIM_PATH_MAX_LENGTH,
} from '../../src/domain/constants/fim.ts';

const extras = (patch: {
  linux?: Partial<FimExtras['linux']>;
  windows?: Partial<FimExtras['windows']>;
}): FimExtras => {
  const base = emptyFimExtras();
  return {
    linux: { ...base.linux, ...patch.linux },
    windows: { ...base.windows, ...patch.windows },
  };
};

const messages = (value: FimExtras) => fimExtrasProblems(value).map((p) => p.message);

describe('normalizeFimPath', () => {
  it.each([
    ['linux', '  /opt/app/  ', '/opt/app'],
    ['linux', '/', '/'],
    ['windows', 'C:/Tools/Agent/', 'C:\\Tools\\Agent'],
    ['windows', 'C:\\', 'C:'],
  ] as const)('%s %j becomes %j', (os, raw, expected) => {
    expect(normalizeFimPath(os, raw)).toBe(expected);
  });
});

describe('fimPathProblem', () => {
  it.each([
    ['/opt/app/config', 'watch'],
    ['/srv/*/conf', 'watch'],
    ['/opt/app/cache', 'ignore'],
    ['/etc/myapp', 'ignore'],
  ] as const)('accepts the Linux path %s to %s', (path, kind) => {
    expect(fimPathProblem('linux', kind, path)).toBeNull();
  });

  it.each([
    ['C:\\Tools\\Agent', 'watch'],
    ['%PROGRAMDATA%\\Vendor\\conf', 'watch'],
    ['%ProgramFiles(x86)%\\App', 'watch'],
    ['%WINDIR%', 'watch'],
    ['C:\\Users\\*\\AppData\\Local\\App', 'watch'],
    ['D:\\Data\\cache', 'ignore'],
  ] as const)('accepts the Windows path %s to %s', (path, kind) => {
    expect(fimPathProblem('windows', kind, path)).toBeNull();
  });

  it.each([
    ['', FIM_MESSAGES.EMPTY],
    ['/', FIM_MESSAGES.ROOT],
    ['/*', FIM_MESSAGES.ROOT],
    ['etc/hosts', FIM_MESSAGES.LINUX_ABSOLUTE],
    ['~/x', FIM_MESSAGES.LINUX_ABSOLUTE],
    ['/opt//app', FIM_MESSAGES.DOUBLED],
    ['/opt/../etc', FIM_MESSAGES.DOTS],
    ['/opt/./app', FIM_MESSAGES.DOTS],
    ['/proc/1', FIM_MESSAGES.PSEUDO('proc')],
    ['/sys', FIM_MESSAGES.PSEUDO('sys')],
    ['/opt/a,/etc', FIM_MESSAGES.LINUX_CHARS],
    ['/opt/a</directories><directories>/', FIM_MESSAGES.LINUX_CHARS],
    ['/opt/a&amp;', FIM_MESSAGES.LINUX_CHARS],
    ['/opt/"x"', FIM_MESSAGES.LINUX_CHARS],
    ['/opt/a\n/etc', FIM_MESSAGES.CONTROL],
    ['/opt/a\u0000', FIM_MESSAGES.CONTROL],
    [`/${'a'.repeat(FIM_PATH_MAX_LENGTH)}`, FIM_MESSAGES.TOO_LONG],
  ])('refuses the Linux path %j', (path, message) => {
    expect(fimPathProblem('linux', 'watch', path)).toBe(message);
  });

  it.each([
    ['C:', FIM_MESSAGES.ROOT],
    ['%SYSTEMDRIVE%', FIM_MESSAGES.ROOT],
    ['C:\\*', FIM_MESSAGES.ROOT],
    ['C:Tools', FIM_MESSAGES.WINDOWS_ABSOLUTE],
    ['\\\\server\\share', FIM_MESSAGES.WINDOWS_ABSOLUTE],
    ['Tools\\x', FIM_MESSAGES.WINDOWS_ABSOLUTE],
    ['%TEMP%\\x', FIM_MESSAGES.WINDOWS_VARIABLE],
    ['%USERPROFILE%\\x', FIM_MESSAGES.WINDOWS_VARIABLE],
    ['C:\\a\\\\b', FIM_MESSAGES.DOUBLED],
    ['C:\\a\\..\\Windows', FIM_MESSAGES.DOTS],
    ['C:\\a\\b:stream', FIM_MESSAGES.COLON],
    ['C:\\PROGRA~1\\App', FIM_MESSAGES.SHORT_NAME],
    ['C:\\a|b', FIM_MESSAGES.WINDOWS_CHARS],
    ['C:\\a<b', FIM_MESSAGES.WINDOWS_CHARS],
  ])('refuses the Windows path %j', (path, message) => {
    expect(fimPathProblem('windows', 'watch', path)).toBe(message);
  });

  it('refuses wildcards in ignored paths, which Wazuh would take literally', () => {
    expect(fimPathProblem('linux', 'ignore', '/opt/*/cache')).toBe(FIM_MESSAGES.IGNORE_WILDCARD);
    expect(fimPathProblem('windows', 'ignore', 'C:\\App\\?')).toBe(FIM_MESSAGES.IGNORE_WILDCARD);
  });
});

describe('fimExtrasProblems', () => {
  it('accepts a sensible set', () => {
    expect(
      fimExtrasProblems(
        extras({
          linux: { watch: ['/opt/app/config'], ignore: ['/opt/app/config/cache', '/etc/myapp'] },
          windows: { watch: ['C:\\Tools'], ignore: ['C:\\Tools\\logs'] },
        }),
      ),
    ).toEqual([]);
  });

  it("refuses ignores that hide SIEMple's persistence paths, whole or in part", () => {
    for (const ignore of [
      '/etc', // holds everything
      '/etc/sudoers', // exactly
      '/etc/sudo', // a prefix: Wazuh would hide /etc/sudoers too
      '/ETC/SUDOERS', // Wazuh compares ignoring case
      '/etc/sudoers.d/admins', // inside a protected folder
      '/etc/ssh/ssh_host_rsa_key',
      '/etc/ssl/certs',
      '/home/bob', // holds /home/*/.ssh
      '/home/bob/.ssh/authorized_keys',
      '/root',
      '/var/spool',
      '/var/spool/cron/root',
    ]) {
      const [problem] = fimExtrasProblems(extras({ linux: { ignore: [ignore] } }));
      expect(problem?.message, ignore).toMatch(/^This would hide .+ which SIEMple watches/);
    }
  });

  it('refuses the same on Windows, through its folder variables and in any case', () => {
    for (const ignore of [
      'C:\\Windows\\System32\\Tasks\\Evil',
      'c:\\windows\\system32\\tasks',
      '%SYSTEMROOT%\\System32\\Tasks\\Microsoft',
      '%WINDIR%\\System32\\drivers',
      'C:\\ProgramData\\Microsoft\\Windows\\Start Menu',
      'C:\\Users\\bob\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\x.lnk',
      'C:\\Users',
      '%WINDIR%',
    ]) {
      const [problem] = fimExtrasProblems(extras({ windows: { ignore: [ignore] } }));
      expect(problem?.message, ignore).toMatch(/^This would hide .+ which SIEMple watches/);
    }
  });

  it("refuses an ignore that hides the administrator's own watched path", () => {
    expect(messages(extras({ linux: { watch: ['/opt/app'], ignore: ['/opt'] } }))).toEqual([
      FIM_MESSAGES.HIDES_OWN('/opt/app'),
    ]);
    expect(messages(extras({ linux: { watch: ['/opt/app'], ignore: ['/opt/app'] } }))).toEqual([
      FIM_MESSAGES.HIDES_OWN('/opt/app'),
    ]);
  });

  it('refuses duplicates (Windows ignoring case) and defaults already watched', () => {
    expect(messages(extras({ linux: { watch: ['/opt/a', '/opt/a'] } }))).toEqual([
      FIM_MESSAGES.DUPLICATE,
    ]);
    expect(messages(extras({ windows: { watch: ['C:\\Tools', 'c:\\tools'] } }))).toEqual([
      FIM_MESSAGES.DUPLICATE,
    ]);
    expect(messages(extras({ linux: { watch: ['/etc/sudoers'] } }))).toEqual([
      FIM_MESSAGES.ALREADY_WATCHED,
    ]);
    expect(messages(extras({ windows: { watch: ['C:\\Windows\\System32\\Tasks'] } }))).toEqual([
      FIM_MESSAGES.ALREADY_WATCHED,
    ]);
  });

  it('caps each list', () => {
    const many = Array.from({ length: FIM_EXTRAS_LIMIT + 1 }, (_, i) => `/opt/app-${i}`);
    expect(fimExtrasProblems(extras({ linux: { watch: many } }))).toEqual([
      { os: 'linux', kind: 'watch', index: null, message: FIM_MESSAGES.TOO_MANY('watch') },
    ]);
  });

  it('ties each problem to its list and position', () => {
    expect(fimExtrasProblems(extras({ windows: { ignore: ['C:\\ok', '%TEMP%\\x'] } }))).toEqual([
      { os: 'windows', kind: 'ignore', index: 1, message: FIM_MESSAGES.WINDOWS_VARIABLE },
    ]);
  });
});

describe('usableFimExtras', () => {
  it('drops stored entries a rule refuses and keeps the rest', () => {
    const stored = extras({
      linux: { watch: ['/opt/app', '/'], ignore: ['/etc/sudo', '/opt/app/cache'] },
      windows: { watch: ['C:\\Tools'], ignore: ['C:\\Windows\\System32\\Tasks'] },
    });
    expect(usableFimExtras(stored)).toEqual(
      extras({
        linux: { watch: ['/opt/app'], ignore: ['/opt/app/cache'] },
        windows: { watch: ['C:\\Tools'], ignore: [] },
      }),
    );
  });

  it('keeps no more than the limit', () => {
    const many = Array.from({ length: FIM_EXTRAS_LIMIT + 5 }, (_, i) => `/opt/app-${i}`);
    expect(usableFimExtras(extras({ linux: { watch: many } })).linux.watch).toHaveLength(
      FIM_EXTRAS_LIMIT,
    );
  });
});

describe('buildBaselineBlock with administrator entries', () => {
  const block = buildBaselineBlock(
    extras({
      linux: { watch: ['/opt/app/config', '/srv/*/conf'], ignore: ['/opt/app/config/cache'] },
      windows: { watch: ['C:\\Tools'], ignore: ['C:\\Tools\\logs'] },
    }),
  );
  const linux = block.slice(block.indexOf('os="Linux"'), block.indexOf('os="Windows"'));
  const windows = block.slice(block.indexOf('os="Windows"'));

  it("adds them to each system's section, watched with whodata and without diffs", () => {
    expect(linux).toContain('<directories whodata="yes">/opt/app/config</directories>');
    expect(linux).toContain('<directories whodata="yes">/srv/*/conf</directories>');
    expect(linux).toContain('<ignore>/opt/app/config/cache</ignore>');
    expect(windows).toContain('<directories whodata="yes">C:\\Tools</directories>');
    expect(windows).toContain('<ignore>C:\\Tools\\logs</ignore>');
    expect(linux).not.toContain('C:\\Tools');
    expect(block).not.toMatch(/report_changes="yes">[^<]*(\/opt\/app|C:\\Tools)/);
  });

  it('writes nothing extra when there are none, and changes the block when they change', () => {
    expect(buildBaselineBlock(emptyFimExtras())).not.toContain('Added by an administrator');
    const written = mergeBaseline('', block);
    expect(written.status).toBe('updated');
    if (written.status !== 'updated') return;
    expect(mergeBaseline(written.content, block)).toEqual({ status: 'unchanged' });
    expect(mergeBaseline(written.content, buildBaselineBlock()).status).toBe('updated');
  });

  it('escapes markup even if a path got past validation', () => {
    const raw = buildBaselineBlock(extras({ linux: { watch: ['/opt/a</directories>&'] } }));
    expect(raw).toContain('/opt/a&lt;/directories&gt;&amp;');
  });
});
