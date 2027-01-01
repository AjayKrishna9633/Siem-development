import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import 'reflect-metadata';
import {
  BASELINE_BLOCK,
  LINUX_FIM,
  WINDOWS_FIM,
  mergeBaseline,
} from '../../src/domain/policies/collection-baseline.policy.ts';
import { fimExtrasProblems } from '../../src/domain/policies/fim-paths.policy.ts';
import { ApplyCollectionBaselineUseCase } from '../../src/application/use-cases/agents/apply-collection-baseline.usecase.ts';
import {
  BASELINE_LOCK_KEY,
  CollectionBaselineJob,
} from '../../src/infrastructure/jobs/collection-baseline.job.ts';
import type {
  IAuditEvent,
  IAuditService,
} from '../../src/application/interfaces/services/audit.service.interface.ts';
import type { IAuditRecord } from '../../src/application/interfaces/repositories/audit-log.repository.interface.ts';
import type { ICacheService } from '../../src/application/interfaces/services/cache.service.interface.ts';
import type {
  ILogger,
  LogFields,
} from '../../src/application/interfaces/services/logger.interface.ts';
import { FakeAgentManager } from '../helpers/fake-agent-manager.ts';
import { FakeFimSettingsRepository } from '../helpers/fake-fim-settings.ts';
import {
  BASELINE_END,
  BASELINE_START,
  BASELINE_VERSION,
  UPDATE_ORCHESTRATOR_TASKS,
  WINDOWS_IGNORE_PATTERN,
} from '../../src/domain/constants/fim-baseline.ts';

// What a fresh 4.14 manager has in the default group.
const FRESH = '<agent_config>\n\n  <!-- Shared agent configuration here -->\n\n</agent_config>\n';

// What Wazuh does to a file it saves: re-indented, blank lines gone, comments kept.
const asWazuhStores = (xml: string) =>
  xml
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => `  ${l}`)
    .join('\n') + '\n';

const updated = (current: string) => {
  const merge = mergeBaseline(current);
  if (merge.status !== 'updated') throw new Error(`expected an update, got ${merge.status}`);
  return merge;
};

describe('mergeBaseline', () => {
  it('appends the baseline to a fresh agent.conf, keeping what was there', () => {
    const merge = updated(FRESH);
    expect(merge.previous).toBe('absent');
    expect(merge.content.startsWith(FRESH.trimEnd())).toBe(true);
    expect(merge.content).toContain(BASELINE_BLOCK);
    expect(merge.content).toContain('<location>/var/log/audit/audit.log</location>');
    expect(merge.content).toContain('<location>Microsoft-Windows-Sysmon/Operational</location>');
  });

  it('sees no change once Wazuh has reformatted what it wrote', () => {
    const stored = asWazuhStores(updated(FRESH).content);
    expect(stored).not.toBe(updated(FRESH).content);
    expect(mergeBaseline(stored)).toEqual({ status: 'unchanged' });
  });

  it("replaces an outdated block and leaves the admin's own config around it", () => {
    const admin =
      '<agent_config name="web-*">\n  <localfile>\n    <location>/var/log/nginx/access.log</location>\n    <log_format>apache</log_format>\n  </localfile>\n</agent_config>';
    const old = [
      admin,
      `<!-- ${BASELINE_START}. old -->`,
      '<agent_config os="Linux"><localfile><location>/var/log/old.log</location></localfile></agent_config>',
      `<!-- ${BASELINE_END} -->`,
      '<!-- admin note after the block -->',
    ].join('\n');
    const merge = updated(old);
    expect(merge.previous).toBe('outdated');
    expect(merge.content).toContain(admin);
    expect(merge.content).toContain('<!-- admin note after the block -->');
    expect(merge.content).not.toContain('/var/log/old.log');
    expect(merge.content).toContain(BASELINE_BLOCK);
    expect(merge.content.split(BASELINE_START)).toHaveLength(2);
  });

  it('does not add the files that the systemd journal already covers', () => {
    // Agents read the journal, or list these files themselves. Added here, each line came twice.
    for (const file of ['auth.log', 'secure', 'syslog', 'messages']) {
      expect(BASELINE_BLOCK).not.toContain(`/var/log/${file}<`);
    }
    expect(BASELINE_BLOCK).not.toContain('journald');
  });

  it('writes into an empty file', () => {
    expect(updated('').content).toBe(`${BASELINE_BLOCK}\n`);
  });

  it('upgrades the version 1 block a manager stored (logs only) and keeps the rest', () => {
    // Real agent.conf from a 4.14 manager after SIEMple wrote version 1, as Wazuh saved it.
    const v1 = readFileSync(
      new URL('../fixtures/wazuh-agent-conf/default-baseline-v1.conf', import.meta.url),
      'utf8',
    ).replace(/\r/g, '');
    const merge = updated(v1);
    expect(merge.previous).toBe('outdated');
    expect(merge.content).toContain('<!-- Shared agent configuration here -->');
    expect(merge.content).toContain(BASELINE_BLOCK);
    expect(merge.content).not.toContain('Version 1.');
    expect(mergeBaseline(asWazuhStores(merge.content))).toEqual({ status: 'unchanged' });
  });

  it('upgrades a version 2 block (file watching without the noise ignores) by itself', () => {
    // Version 2 as Wazuh stores it (re-indented): what installs run before version 3.
    const v2 = readFileSync(
      new URL('../fixtures/wazuh-agent-conf/default-baseline-v2.conf', import.meta.url),
      'utf8',
    ).replace(/\r/g, '');
    expect(v2).toContain('Version 2.');
    const merge = updated(v2);
    expect(merge.previous).toBe('outdated');
    expect(merge.content).toContain('<!-- Shared agent configuration here -->');
    expect(merge.content).toContain(`<!-- Version ${BASELINE_VERSION}.`);
    expect(merge.content).toContain('<ignore>/etc/passwd.lock</ignore>');
    expect(v2).toContain('<location>/var/log/auth.log</location>');
    expect(merge.content).not.toContain('<location>/var/log/auth.log</location>');
    expect(merge.content).not.toContain('Version 2.');
    expect(merge.content.split(BASELINE_START)).toHaveLength(2);
    expect(mergeBaseline(asWazuhStores(merge.content))).toEqual({ status: 'unchanged' });
  });

  it.each([
    ['only a start marker', `${FRESH}<!-- ${BASELINE_START} -->`],
    ['only an end marker', `${FRESH}<!-- ${BASELINE_END} -->`],
    ['two blocks', `${BASELINE_BLOCK}\n${BASELINE_BLOCK}`],
    ['the end before the start', `<!-- ${BASELINE_END} -->\n<!-- ${BASELINE_START} -->`],
  ])('leaves the file alone with %s', (_label, current) => {
    expect(mergeBaseline(current).status).toBe('conflict');
  });
});

// The <directories> entries of a syscheck block: their paths and whether they keep diffs.
const watched = (block: string) =>
  [...block.matchAll(/<directories([^>]*)>([^<]+)<\/directories>/g)].flatMap(([, attrs, list]) =>
    (list as string).split(',').map((path) => ({
      path,
      diffs: (attrs as string).includes('report_changes="yes"'),
      whodata: (attrs as string).includes('whodata="yes"'),
    })),
  );

// The plain <ignore> entries of a syscheck block (sregex ones are checked on their own).
const ignored = (block: string) =>
  [...block.matchAll(/<ignore>([^<]+)<\/ignore>/g)].map((m) => m[1] as string);

describe('the file integrity part of the baseline', () => {
  it('sits inside the Linux and Windows sections', () => {
    const linux = BASELINE_BLOCK.indexOf('<agent_config os="Linux">');
    const windows = BASELINE_BLOCK.indexOf('<agent_config os="Windows">');
    expect(BASELINE_BLOCK.indexOf(LINUX_FIM)).toBeGreaterThan(linux);
    expect(BASELINE_BLOCK.indexOf(LINUX_FIM)).toBeLessThan(windows);
    expect(BASELINE_BLOCK.indexOf(WINDOWS_FIM)).toBeGreaterThan(windows);
  });

  it('scans Windows agents hourly and leaves Linux at the agent’s own frequency', () => {
    expect(WINDOWS_FIM).toContain('<frequency>3600</frequency>');
    expect(LINUX_FIM).not.toContain('<frequency>');
    // Exactly one, inside the Windows section's syscheck block.
    const windows = BASELINE_BLOCK.slice(BASELINE_BLOCK.indexOf('<agent_config os="Windows">'));
    expect(BASELINE_BLOCK.match(/<frequency>/g)).toHaveLength(1);
    expect(windows).toMatch(/<syscheck>\s*<frequency>3600<\/frequency>/);
  });

  it('rewrites a version 3 block (no Windows frequency) by itself', () => {
    const v3 = asWazuhStores(
      BASELINE_BLOCK.replace(`Version ${BASELINE_VERSION}.`, 'Version 3.').replace(
        /\n\s*<frequency>3600<\/frequency>/,
        '',
      ),
    );
    expect(v3).not.toContain('<frequency>');
    const merge = updated(v3);
    expect(merge.previous).toBe('outdated');
    expect(merge.content).toContain('<frequency>3600</frequency>');
    expect(mergeBaseline(asWazuhStores(merge.content))).toEqual({ status: 'unchanged' });
  });

  it('watches the critical paths as they change, with who did it where the host allows', () => {
    const linux = watched(LINUX_FIM).map((w) => w.path);
    for (const path of [
      '/etc',
      '/root/.ssh',
      '/home/*/.ssh',
      '/var/spool/cron',
      '/etc/systemd/system',
    ]) {
      expect(linux).toContain(path);
    }
    expect(watched(WINDOWS_FIM).map((w) => w.path)).toContain('%WINDIR%\\System32\\drivers\\etc');
    expect(WINDOWS_FIM).toContain('CurrentVersion\\Run</windows_registry>');
    expect([...watched(LINUX_FIM), ...watched(WINDOWS_FIM)].every((w) => w.whodata)).toBe(true);
  });

  it('keeps diffs to config files and never for secrets', () => {
    const diffs = watched(LINUX_FIM)
      .filter((w) => w.diffs)
      .map((w) => w.path);
    expect(diffs).toEqual(
      expect.arrayContaining([
        '/etc/ssh/sshd_config',
        '/etc/sudoers',
        '/root/.ssh/authorized_keys',
      ]),
    );
    // Whole folders with secrets in them are watched without diffs.
    expect(diffs).not.toContain('/etc');
    expect(diffs).not.toContain('/root/.ssh');
    expect(diffs.some((p) => /shadow|ssh_host_|\/id_|private/.test(p))).toBe(false);
    for (const secret of ['<nodiff>/etc/shadow</nodiff>', '<nodiff>/etc/gshadow</nodiff>']) {
      expect(LINUX_FIM).toContain(secret);
    }
    expect(LINUX_FIM).toMatch(/<nodiff type="sregex">[^<]*\/\.ssh\/id_[^<]*<\/nodiff>/);
  });

  it('ignores the files the system rewrites on its own', () => {
    const linux = ignored(LINUX_FIM);
    for (const lock of ['passwd', 'shadow', 'group', 'gshadow', 'subuid', 'subgid']) {
      expect(linux).toContain(`/etc/${lock}.lock`);
    }
    expect(linux).toEqual(expect.arrayContaining(['/etc/.updated', '/etc/lvm/backup']));
    expect(sregexMatches(WINDOWS_IGNORE_PATTERN, `${ORCHESTRATOR}\\schedule scan`)).toBe(true);
  });

  it('never ignores a path an attacker would use to stay on the host', () => {
    // Wazuh compares a plain <ignore> with the START of each path, ignoring case, so an ignore
    // hides a path when that path, or a folder holding it, starts with it.
    const persistence = [
      ...watched(LINUX_FIM).map((w) => w.path),
      '/etc/ld.so.preload',
      '/etc/resolv.conf',
      '/etc/ssl/certs',
      '/etc/alternatives',
      '/etc/cups/printers.conf',
    ];
    for (const ignore of ignored(LINUX_FIM)) {
      for (const path of persistence) {
        // Inside /etc is fine (that's where the noise is); inside a persistence path isn't.
        const hides =
          path.toLowerCase().startsWith(ignore.toLowerCase()) ||
          (path !== '/etc' && ignore.toLowerCase().startsWith(`${path.toLowerCase()}/`));
        expect(hides, `${ignore} hides ${path}`).toBe(false);
      }
    }
    // And they pass the same check an administrator's ignores do.
    const linuxOnly = {
      linux: { watch: [], ignore: ignored(LINUX_FIM) },
      windows: { watch: [], ignore: [] },
    };
    expect(fimExtrasProblems(linuxOnly)).toEqual([]);
  });

  it('ignores Windows Update tasks by exact name, so a lookalike or a new task still shows', () => {
    // No plain <ignore> on Windows: it would be a prefix, and "Schedule Work" would also hide an
    // attacker's "Schedule Work Updater".
    expect(ignored(WINDOWS_FIM)).toEqual([]);
    for (const task of UPDATE_ORCHESTRATOR_TASKS) {
      expect(sregexMatches(WINDOWS_IGNORE_PATTERN, `${ORCHESTRATOR}\\${task.toLowerCase()}`)).toBe(
        true,
      );
    }
    for (const other of [
      `${ORCHESTRATOR}\\schedule work updater`,
      `${ORCHESTRATOR}\\evil`,
      `${ORCHESTRATOR}`,
      'c:\\windows\\system32\\tasks\\schedule scan',
      'c:\\windows\\system32\\tasks\\microsoft\\windows\\defrag\\scheduleddefrag',
    ]) {
      expect(sregexMatches(WINDOWS_IGNORE_PATTERN, other), other).toBe(false);
    }
  });

  it("uses only what Wazuh's simple patterns understand", () => {
    // sregex has ^, $ and |, nothing else: a group or class silently matches nothing (seen live).
    // The Windows pattern holds backslashes as path separators; that they are taken literally is
    // checked on a Windows agent (lab checklist section 13). If not, it matches nothing and the
    // noise stays: nothing is hidden.
    const patterns = [...BASELINE_BLOCK.matchAll(/type="sregex">([^<]+)</g)].map(
      (m) => m[1] as string,
    );
    expect(patterns.length).toBeGreaterThan(0);
    for (const pattern of patterns) expect(pattern).not.toMatch(/[()[\]{}*+?]/);
    expect(LINUX_FIM).not.toMatch(/type="sregex">[^<]*\\/);
  });
});

// Wazuh's sregex as far as these patterns use it: alternatives split on |, each anchored with ^
// and $, compared as plain text.
const sregexMatches = (pattern: string, path: string): boolean =>
  pattern.split('|').some((alternative) => {
    const start = alternative.startsWith('^');
    const end = alternative.endsWith('$');
    const text = alternative.slice(start ? 1 : 0, end ? -1 : undefined);
    if (start && end) return path === text;
    if (start) return path.startsWith(text);
    if (end) return path.endsWith(text);
    return path.includes(text);
  });

const ORCHESTRATOR = 'c:\\windows\\system32\\tasks\\microsoft\\windows\\updateorchestrator';

class RecordingAudit implements IAuditService {
  events: IAuditEvent[] = [];
  async record(event: IAuditEvent): Promise<void> {
    this.events.push(event);
  }
  prepare(): IAuditRecord {
    throw new Error('not used');
  }
}

describe('ApplyCollectionBaselineUseCase', () => {
  it('writes the baseline once, audits it, then finds nothing to do', async () => {
    const manager = new FakeAgentManager();
    const audit = new RecordingAudit();
    const apply = new ApplyCollectionBaselineUseCase(
      manager,
      audit,
      new FakeFimSettingsRepository(),
    );

    expect(await apply.execute()).toEqual({
      status: 'updated',
      group: 'default',
      previous: 'absent',
    });
    expect(manager.groupConfigs.get('default')).toContain(BASELINE_START);
    expect(audit.events).toEqual([
      expect.objectContaining({
        action: 'agent.collection_baseline.applied',
        targetType: 'agent_group',
        targetId: 'default',
        metadata: { baselineVersion: BASELINE_VERSION, previous: 'absent', adminPaths: 0 },
      }),
    ]);

    expect(await apply.execute()).toEqual({ status: 'unchanged', group: 'default' });
    expect(manager.calls.filter((c) => c.method === 'putGroupConfiguration')).toHaveLength(1);
    expect(audit.events).toHaveLength(1);
  });

  it("writes an administrator's paths, leaving out stored ones a rule now refuses", async () => {
    const manager = new FakeAgentManager();
    const audit = new RecordingAudit();
    const settings = new FakeFimSettingsRepository();
    settings.settings.extras.linux = { watch: ['/opt/app', '/'], ignore: ['/etc/sudo'] };
    settings.settings.extras.windows.watch = ['C:\\Tools'];
    const apply = new ApplyCollectionBaselineUseCase(manager, audit, settings);

    expect(await apply.execute()).toMatchObject({ status: 'updated' });
    const conf = manager.groupConfigs.get('default') ?? '';
    expect(conf).toContain('<directories whodata="yes">/opt/app</directories>');
    expect(conf).toContain('<directories whodata="yes">C:\\Tools</directories>');
    expect(conf).not.toContain('>/</directories>');
    expect(conf).not.toContain('<ignore>/etc/sudo</ignore>');
    expect(audit.events[0]?.metadata).toMatchObject({ adminPaths: 2 });

    // A change of paths alone is enough to rewrite the block.
    settings.settings.extras.linux.watch = ['/opt/other'];
    expect(await apply.execute()).toMatchObject({ status: 'updated', previous: 'outdated' });
    expect(manager.groupConfigs.get('default')).not.toContain('/opt/app<');
  });

  it('changes nothing when the markers are broken', async () => {
    const manager = new FakeAgentManager();
    manager.groupConfigs.set('default', `${FRESH}<!-- ${BASELINE_START} -->\n`);
    const audit = new RecordingAudit();
    const result = await new ApplyCollectionBaselineUseCase(
      manager,
      audit,
      new FakeFimSettingsRepository(),
    ).execute();
    expect(result.status).toBe('conflict');
    expect(manager.calls.some((c) => c.method === 'putGroupConfiguration')).toBe(false);
    expect(audit.events).toEqual([]);
  });
});

class MemoryCache implements ICacheService {
  values = new Map<string, unknown>();
  async set<T>(key: string, value: T): Promise<void> {
    this.values.set(key, value);
  }
  async setIfAbsent<T>(key: string, value: T): Promise<boolean> {
    if (this.values.has(key)) return false;
    this.values.set(key, value);
    return true;
  }
  async setIfPresent<T>(key: string, value: T): Promise<boolean> {
    if (!this.values.has(key)) return false;
    this.values.set(key, value);
    return true;
  }
  async get<T>(key: string): Promise<T | null> {
    return (this.values.get(key) as T) ?? null;
  }
  async delete(key: string): Promise<void> {
    this.values.delete(key);
  }
}

class RecordingLogger implements ILogger {
  lines: { level: string; message: string; fields?: LogFields }[] = [];
  debug() {}
  info(message: string, fields?: LogFields) {
    this.lines.push({ level: 'info', message, fields });
  }
  warn(message: string, fields?: LogFields) {
    this.lines.push({ level: 'warn', message, fields });
  }
  error(message: string, fields?: LogFields) {
    this.lines.push({ level: 'error', message, fields });
  }
  child(): ILogger {
    return this;
  }
}

describe('CollectionBaselineJob', () => {
  const setup = () => {
    const manager = new FakeAgentManager();
    const cache = new MemoryCache();
    const logger = new RecordingLogger();
    const job = new CollectionBaselineJob(
      new ApplyCollectionBaselineUseCase(
        manager,
        new RecordingAudit(),
        new FakeFimSettingsRepository(),
      ),
      cache,
      logger,
    );
    return { manager, cache, logger, job };
  };

  it('reports a failure while Wazuh is down, warning once, and recovers', async () => {
    const { manager, cache, logger, job } = setup();
    manager.down = true;
    expect(await job.tick()).toBe('failed');
    cache.values.delete(BASELINE_LOCK_KEY);
    expect(await job.tick()).toBe('failed');
    expect(logger.lines.filter((l) => l.level === 'warn')).toHaveLength(1);

    manager.down = false;
    cache.values.delete(BASELINE_LOCK_KEY);
    expect(await job.tick()).toMatchObject({ status: 'updated' });
    expect(logger.lines.map((l) => l.message)).toContain('The agent baseline is in place again');
  });

  it('skips the run when another replica holds the lock', async () => {
    const { manager, cache, job } = setup();
    cache.values.set(BASELINE_LOCK_KEY, 1);
    expect(await job.tick()).toBeNull();
    expect(manager.calls).toEqual([]);
  });
});
