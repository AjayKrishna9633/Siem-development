import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ICacheService } from '../../src/application/interfaces/services/cache.service.interface.ts';
import type { IAgentFim } from '../../src/application/interfaces/services/agent-fim.interface.ts';
import {
  WazuhApiClient,
  type IHttpRequest,
  type IHttpResponse,
} from '../../src/infrastructure/integrations/wazuh/wazuh-api.client.ts';
import { WazuhAgentFim } from '../../src/infrastructure/integrations/wazuh/wazuh-agent-fim.ts';
import { CachedAgentFim } from '../../src/infrastructure/integrations/wazuh/cached-agent-fim.ts';
import { PinoLogger, createRootLogger } from '../../src/infrastructure/logging/pino-logger.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';

// Recorded from a real Wazuh 4.14.10 manager (tests/fixtures/wazuh-syscheck).
const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../fixtures/wazuh-syscheck/${name}`, import.meta.url), 'utf8'),
  ) as unknown;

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

// One canned reply per call (the login is answered automatically).
const fimWith = (reply: { status: number; body: unknown }) => {
  const sent: IHttpRequest[] = [];
  const transport = async (req: IHttpRequest): Promise<IHttpResponse> => {
    sent.push(req);
    if (req.url.pathname === '/security/user/authenticate') {
      return { status: 200, body: JSON.stringify({ data: { token: 'jwt' } }) };
    }
    return { status: reply.status, body: JSON.stringify(reply.body) };
  };
  const client = new WazuhApiClient(
    {
      baseUrl: 'https://wazuh-manager:55000',
      username: 'siemple-api',
      password: 'secret',
      caFile: undefined,
      tlsInsecure: false,
    },
    new MemoryCache(),
    new PinoLogger(createRootLogger({ service: 'test', level: 'silent', pretty: false })),
    transport,
  );
  const calls = () => sent.filter((r) => r.url.pathname !== '/security/user/authenticate');
  return { fim: new WazuhAgentFim(client), calls };
};

describe('WazuhAgentFim.listFiles', () => {
  it('reads the tracked files and asks for a stable order', async () => {
    const { fim, calls } = fimWith({ status: 200, body: fixture('linux-deb-files.json') });
    const page = await fim.listFiles('001', { limit: 3, offset: 0 });
    expect(page.total).toBe(1061);
    expect(page.items).toHaveLength(3);
    expect(page.items[0]).toMatchObject({
      type: 'file',
      user: 'root',
      group: 'root',
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      recordedAt: expect.stringMatching(/^2026-12-08T/),
      changes: expect.any(Number),
    });
    const params = calls()[0]?.url.searchParams;
    expect(calls()[0]?.url.pathname).toBe('/syscheck/001');
    expect(params?.get('sort')).toBe('+file');
    expect(params?.get('limit')).toBe('3');
    expect(params?.has('q')).toBe(false);
  });

  it('passes a search and an exact file, and tolerates entries without attributes', async () => {
    const { fim, calls } = fimWith({ status: 200, body: fixture('linux-deb-files-search.json') });
    const page = await fim.listFiles('001', { limit: 10, offset: 0, search: 'siemple-fim-diff' });
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((f) => f.attributes === null || typeof f.attributes === 'string')).toBe(
      true,
    );
    expect(calls()[0]?.url.searchParams.get('search')).toBe('siemple-fim-diff');

    const exact = fimWith({ status: 200, body: fixture('linux-deb-file-exact.json') });
    const one = await exact.fim.listFiles('001', {
      limit: 1,
      offset: 0,
      file: '/etc/ssh/sshd_config',
    });
    expect(one.items.map((f) => f.path)).toEqual(['/etc/ssh/sshd_config']);
    expect(exact.calls()[0]?.url.searchParams.get('file')).toBe('/etc/ssh/sshd_config');
  });

  it('answers an empty list for an agent that never connected (2007)', async () => {
    const { fim } = fimWith({ status: 400, body: fixture('never-connected.json') });
    await expect(fim.listFiles('003', { limit: 50, offset: 0 })).resolves.toEqual({
      items: [],
      total: 0,
    });
  });

  it("refuses the manager's own id and odd ids without asking Wazuh", async () => {
    const { fim, calls } = fimWith({ status: 200, body: {} });
    await expect(fim.listFiles('000', { limit: 1, offset: 0 })).rejects.toMatchObject({
      code: AppErrorCode.AGENT_NOT_FOUND,
    });
    await expect(fim.listFiles('../1', { limit: 1, offset: 0 })).rejects.toMatchObject({
      code: AppErrorCode.AGENT_NOT_FOUND,
    });
    expect(calls()).toEqual([]);
  });

  it('treats an unexpected reply as the manager being unavailable', async () => {
    const { fim } = fimWith({ status: 400, body: fixture('limit-too-large.json') });
    await expect(fim.listFiles('001', { limit: 1, offset: 0 })).rejects.toMatchObject({
      code: AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
    });
  });
});

describe('WazuhAgentFim.getLastScan', () => {
  it('reads the start and end of the last scan', async () => {
    const { fim, calls } = fimWith({ status: 200, body: fixture('linux-deb-last-scan.json') });
    await expect(fim.getLastScan('001')).resolves.toEqual({
      startedAt: '2026-12-08T10:02:56+00:00',
      endedAt: '2026-12-08T10:02:57+00:00',
    });
    expect(calls()[0]?.url.pathname).toBe('/syscheck/001/last_scan');
  });

  it('is null for an agent that never connected', async () => {
    const { fim } = fimWith({ status: 400, body: fixture('never-connected.json') });
    await expect(fim.getLastScan('003')).resolves.toBeNull();
  });

  // Seen live on 4.14.10: last_scan of a never-connected agent is a 200 with both times null,
  // and a scan still running has a start but no end.
  it('is null when Wazuh reports no start and no end, and keeps a running scan', async () => {
    const reply = (start: string | null, end: string | null) => ({
      data: { affected_items: [{ start, end }], total_affected_items: 1, failed_items: [] },
      error: 0,
    });
    await expect(
      fimWith({ status: 200, body: reply(null, null) }).fim.getLastScan('003'),
    ).resolves.toBeNull();
    await expect(
      fimWith({ status: 200, body: reply('2026-12-08T12:35:58+00:00', null) }).fim.getLastScan(
        '001',
      ),
    ).resolves.toEqual({ startedAt: '2026-12-08T12:35:58+00:00', endedAt: null });
  });
});

describe('WazuhAgentFim.startScan', () => {
  it('starts a scan on that agent only', async () => {
    const { fim, calls } = fimWith({ status: 200, body: fixture('run-scan.json') });
    await fim.startScan('001');
    expect(calls()[0]?.method).toBe('PUT');
    expect(calls()[0]?.url.pathname).toBe('/syscheck');
    expect(calls()[0]?.url.searchParams.get('agents_list')).toBe('001');
  });

  it('turns 1701 into AGENT_NOT_FOUND and 1707 into AGENT_NOT_ACTIVE', async () => {
    await expect(
      fimWith({ status: 200, body: fixture('run-scan-unknown-agent.json') }).fim.startScan('999'),
    ).rejects.toMatchObject({ code: AppErrorCode.AGENT_NOT_FOUND });
    await expect(
      fimWith({ status: 200, body: fixture('run-scan-not-active.json') }).fim.startScan('003'),
    ).rejects.toMatchObject({ code: AppErrorCode.AGENT_NOT_ACTIVE });
  });

  it('treats anything else as the manager being unavailable', async () => {
    await expect(
      fimWith({ status: 500, body: { error: 1000 } }).fim.startScan('001'),
    ).rejects.toMatchObject({
      code: AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
    });
  });
});

describe('WazuhAgentFim.getWatchedPaths', () => {
  it("reads the agent's live settings, path by path", async () => {
    const { fim, calls } = fimWith({
      status: 200,
      body: fixture('linux-deb-config-whodata-fallback.json'),
    });
    const watched = await fim.getWatchedPaths('001');
    expect(calls()[0]?.url.pathname).toBe('/agents/001/config/syscheck/syscheck');
    expect(watched).toHaveLength(30);
    // whodata was asked for; without auditd the agent watches in real time instead.
    expect(watched?.find((w) => w.path === '/etc/ssh/sshd_config')?.options).toEqual(
      expect.arrayContaining(['realtime', 'report_changes']),
    );
    expect(watched?.some((w) => w.options.includes('check_whodata'))).toBe(false);
  });

  it('is null for an agent that is not connected (1740)', async () => {
    const { fim } = fimWith({ status: 400, body: fixture('config-not-active.json') });
    expect(await fim.getWatchedPaths('003')).toBeNull();
  });

  it('turns 1701 into AGENT_NOT_FOUND and anything else into unavailable', async () => {
    await expect(
      fimWith({ status: 404, body: fixture('config-unknown-agent.json') }).fim.getWatchedPaths(
        '999',
      ),
    ).rejects.toMatchObject({ code: AppErrorCode.AGENT_NOT_FOUND });
    await expect(
      fimWith({ status: 200, body: { data: {} } }).fim.getWatchedPaths('001'),
    ).rejects.toMatchObject({ code: AppErrorCode.AGENT_MANAGER_UNAVAILABLE });
  });

  it("refuses the manager's own id without asking Wazuh", async () => {
    const { fim, calls } = fimWith({ status: 200, body: {} });
    await expect(fim.getWatchedPaths('000')).rejects.toMatchObject({
      code: AppErrorCode.AGENT_NOT_FOUND,
    });
    expect(calls()).toHaveLength(0);
  });
});

// Counts calls to the live adapter behind the cache.
class CountingFim implements IAgentFim {
  calls: string[] = [];
  async listFiles() {
    this.calls.push('list');
    return { items: [], total: this.calls.length };
  }
  async getLastScan() {
    this.calls.push('scan');
    return { startedAt: 'a', endedAt: 'b' };
  }
  async startScan() {
    this.calls.push('start');
  }
  async getWatchedPaths() {
    this.calls.push('watched');
    return null;
  }
}

describe('CachedAgentFim', () => {
  it('caches each page, and a scan makes the next read fresh', async () => {
    const inner = new CountingFim();
    const cached = new CachedAgentFim(inner, new MemoryCache());
    const q = { limit: 50, offset: 0 };
    expect((await cached.listFiles('001', q)).total).toBe(1);
    expect((await cached.listFiles('001', q)).total).toBe(1);
    expect(inner.calls).toEqual(['list']);
    // A different page or search is its own entry.
    await cached.listFiles('001', { ...q, search: 'ssh' });
    expect(inner.calls).toEqual(['list', 'list']);

    await cached.startScan('001');
    await cached.listFiles('001', q);
    expect(inner.calls).toEqual(['list', 'list', 'start', 'list']);
    // Other agents keep their cache.
    await cached.listFiles('002', q);
    await cached.listFiles('002', q);
    expect(inner.calls.filter((c) => c === 'list')).toHaveLength(4);
  });

  it('never caches the last scan, so a finished scan shows at once', async () => {
    const inner = new CountingFim();
    const cached = new CachedAgentFim(inner, new MemoryCache());
    await cached.getLastScan('001');
    await cached.getLastScan('001');
    expect(inner.calls).toEqual(['scan', 'scan']);
  });

  it('caches the watched paths, even a null answer', async () => {
    const inner = new CountingFim();
    const cached = new CachedAgentFim(inner, new MemoryCache());
    expect(await cached.getWatchedPaths('001')).toBeNull();
    expect(await cached.getWatchedPaths('001')).toBeNull();
    expect(inner.calls).toEqual(['watched']);
  });
});
