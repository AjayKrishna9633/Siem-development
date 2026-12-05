import { describe, expect, it } from 'vitest';
import 'reflect-metadata';
import {
  BASELINE_BLOCK,
  BASELINE_END,
  BASELINE_START,
  mergeBaseline,
} from '../../src/domain/policies/collection-baseline.policy.ts';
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
    expect(merge.content).toContain('<location>/var/log/auth.log</location>');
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

  it('writes into an empty file', () => {
    expect(updated('').content).toBe(`${BASELINE_BLOCK}\n`);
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
    const apply = new ApplyCollectionBaselineUseCase(manager, audit);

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
        metadata: { baselineVersion: 1, previous: 'absent' },
      }),
    ]);

    expect(await apply.execute()).toEqual({ status: 'unchanged', group: 'default' });
    expect(manager.calls.filter((c) => c.method === 'putGroupConfiguration')).toHaveLength(1);
    expect(audit.events).toHaveLength(1);
  });

  it('changes nothing when the markers are broken', async () => {
    const manager = new FakeAgentManager();
    manager.groupConfigs.set('default', `${FRESH}<!-- ${BASELINE_START} -->\n`);
    const audit = new RecordingAudit();
    const result = await new ApplyCollectionBaselineUseCase(manager, audit).execute();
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
      new ApplyCollectionBaselineUseCase(manager, new RecordingAudit()),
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
    expect(logger.lines.map((l) => l.message)).toContain(
      'Baseline log collection is in place again',
    );
  });

  it('skips the run when another replica holds the lock', async () => {
    const { manager, cache, job } = setup();
    cache.values.set(BASELINE_LOCK_KEY, 1);
    expect(await job.tick()).toBeNull();
    expect(manager.calls).toEqual([]);
  });
});
