import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { ICacheService } from '../../src/application/interfaces/services/cache.service.interface.ts';
import type { IAgentSca } from '../../src/application/interfaces/services/agent-sca.interface.ts';
import {
  WazuhApiClient,
  type IHttpRequest,
  type IHttpResponse,
} from '../../src/infrastructure/integrations/wazuh/wazuh-api.client.ts';
import { WazuhAgentSca } from '../../src/infrastructure/integrations/wazuh/wazuh-agent-sca.ts';
import { CachedAgentSca } from '../../src/infrastructure/integrations/wazuh/cached-agent-sca.ts';
import { PinoLogger, createRootLogger } from '../../src/infrastructure/logging/pino-logger.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';

// Recorded from a real Wazuh 4.14.10 manager (tests/fixtures/wazuh-sca).
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../fixtures/wazuh-sca/${name}`, import.meta.url), 'utf8'));

class MemoryCache implements ICacheService {
  values = new Map<string, unknown>();
  ttls: number[] = [];
  async set<T>(key: string, value: T, ttl?: number): Promise<void> {
    this.values.set(key, value);
    if (ttl !== undefined) this.ttls.push(ttl);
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

interface IReply {
  status: number;
  body: unknown;
}

// Answers by path: `/sca/006` and `/sca/006/checks/<policy>` can each have their own reply.
const scaWith = (replies: Record<string, IReply>) => {
  const sent: IHttpRequest[] = [];
  const transport = async (req: IHttpRequest): Promise<IHttpResponse> => {
    sent.push(req);
    if (req.url.pathname === '/security/user/authenticate') {
      return { status: 200, body: JSON.stringify({ data: { token: 'jwt' } }) };
    }
    const reply = replies[req.url.pathname] ?? { status: 500, body: {} };
    return { status: reply.status, body: JSON.stringify(reply.body) };
  };
  const logger = new PinoLogger(
    createRootLogger({ service: 'test', level: 'silent', pretty: false }),
  );
  const warn = vi.spyOn(logger, 'warn');
  const client = new WazuhApiClient(
    {
      baseUrl: 'https://wazuh-manager:55000',
      username: 'siemple-api',
      password: 'secret',
      caFile: undefined,
      tlsInsecure: false,
    },
    new MemoryCache(),
    logger,
    transport,
  );
  const calls = () => sent.filter((r) => r.url.pathname !== '/security/user/authenticate');
  return { sca: new WazuhAgentSca(client, undefined, logger), client, logger, calls, warn };
};

const UBUNTU = '/sca/006';
const UBUNTU_CHECKS = '/sca/006/checks/cis_ubuntu24-04';
const ubuntu = {
  [UBUNTU]: { status: 200, body: fixture('policies-ubuntu.json') },
  [UBUNTU_CHECKS]: { status: 200, body: fixture('checks-ubuntu.json') },
};

describe('WazuhAgentSca.listPolicies', () => {
  it('reads the policies of an agent', async () => {
    const { sca, calls } = scaWith(ubuntu);
    const policies = await sca.listPolicies('006');
    expect(policies).toHaveLength(1);
    expect(policies[0]).toMatchObject({ policyId: 'cis_ubuntu24-04', total: 279, score: 50 });
    expect(calls()[0]?.url.pathname).toBe(UBUNTU);
  });

  it('still returns the last results of a disconnected agent (no error from Wazuh)', async () => {
    const { sca } = scaWith({
      '/sca/003': { status: 200, body: fixture('policies-windows-disconnected.json') },
    });
    await expect(sca.listPolicies('003')).resolves.toMatchObject([
      { policyId: 'cis_win11_enterprise', total: 482 },
    ]);
  });

  it('maps failed_items 1701 inside an HTTP 200 to AGENT_NOT_FOUND', async () => {
    const { sca } = scaWith({ '/sca/999': { status: 200, body: fixture('unknown-agent.json') } });
    await expect(sca.listPolicies('999')).rejects.toMatchObject({
      code: AppErrorCode.AGENT_NOT_FOUND,
    });
  });

  it('answers an empty list for an agent with no database (2007), as a 400 or a failed item', async () => {
    const noDb = { error: { code: 2007, message: 'There is no database for agent 005' } };
    const asHttp = scaWith({ '/sca/005': { status: 400, body: { ...noDb.error, error: 2007 } } });
    await expect(asHttp.sca.listPolicies('005')).resolves.toEqual([]);
    const asItem = scaWith({
      '/sca/005': {
        status: 200,
        body: { data: { affected_items: [], total_affected_items: 0, failed_items: [noDb] } },
      },
    });
    await expect(asItem.sca.listPolicies('005')).resolves.toEqual([]);
  });

  it('treats any other failed item as the manager being unavailable, not as "no policies"', async () => {
    const { sca } = scaWith({
      '/sca/006': {
        status: 200,
        body: {
          data: {
            affected_items: [],
            total_affected_items: 0,
            failed_items: [{ error: { code: 1707 } }],
          },
        },
      },
    });
    await expect(sca.listPolicies('006')).rejects.toMatchObject({
      code: AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
    });
  });

  it('is unavailable on a server error or a body it does not know', async () => {
    const down = scaWith({ '/sca/006': { status: 500, body: {} } });
    await expect(down.sca.listPolicies('006')).rejects.toMatchObject({
      code: AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
    });
    const odd = scaWith({ '/sca/006': { status: 200, body: { data: { affected_items: 'x' } } } });
    await expect(odd.sca.listPolicies('006')).rejects.toMatchObject({
      code: AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
    });
  });

  it("refuses the manager's own id and odd ids without asking Wazuh", async () => {
    const { sca, calls } = scaWith(ubuntu);
    for (const id of ['000', '../1', '6', 'abc']) {
      await expect(sca.listPolicies(id)).rejects.toMatchObject({
        code: AppErrorCode.AGENT_NOT_FOUND,
      });
    }
    expect(calls()).toHaveLength(0);
  });

  it('drops a policy row it cannot read and says so in the log', async () => {
    const good = (fixture('policies-ubuntu.json') as { data: { affected_items: unknown[] } }).data
      .affected_items[0];
    const { sca, warn } = scaWith({
      '/sca/006': {
        status: 200,
        body: {
          data: {
            affected_items: [good, { name: 'no id' }],
            total_affected_items: 2,
            failed_items: [],
          },
        },
      },
    });
    await expect(sca.listPolicies('006')).resolves.toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('dropped 1 unreadable policy'),
      expect.anything(),
    );
  });
});

describe('WazuhAgentSca.listChecks', () => {
  it('reads a page, sorted by id, with the clamped limit and no `q`', async () => {
    const { sca, calls } = scaWith(ubuntu);
    const page = await sca.listChecks('006', 'cis_ubuntu24-04', { limit: 20, offset: 0 });
    expect(page.total).toBe(279);
    expect(page.items).toHaveLength(20);
    const checks = calls().find((c) => c.url.pathname === UBUNTU_CHECKS);
    expect(checks?.url.searchParams.get('sort')).toBe('+id');
    expect(checks?.url.searchParams.get('limit')).toBe('20');
    expect(checks?.url.searchParams.has('q')).toBe(false);
    expect(checks?.url.searchParams.has('result')).toBe(false);
  });

  it('puts free text in `search` and maps each result to the name Wazuh uses', async () => {
    const { sca, calls } = scaWith(ubuntu);
    await sca.listChecks('006', 'cis_ubuntu24-04', {
      limit: 5,
      offset: 10,
      search: '  ssh ',
      result: 'not_applicable',
    });
    const params = calls().find((c) => c.url.pathname === UBUNTU_CHECKS)?.url.searchParams;
    expect(params?.get('search')).toBe('ssh');
    expect(params?.get('result')).toBe('not applicable');
    expect(params?.get('offset')).toBe('10');
    await sca.listChecks('006', 'cis_ubuntu24-04', { limit: 5, offset: 0, result: 'failed' });
    expect(
      calls()
        .filter((c) => c.url.pathname === UBUNTU_CHECKS)
        .at(-1)
        ?.url.searchParams.get('result'),
    ).toBe('failed');
  });

  it('finds one check by id with q=id=<n>, and refuses an id that is not a whole number', async () => {
    const { sca, calls } = scaWith(ubuntu);
    await sca.listChecks('006', 'cis_ubuntu24-04', { limit: 1, offset: 0, id: 35520 });
    expect(
      calls()
        .find((c) => c.url.pathname === UBUNTU_CHECKS)
        ?.url.searchParams.get('q'),
    ).toBe('id=35520');
    for (const id of [1.5, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        sca.listChecks('006', 'cis_ubuntu24-04', { limit: 1, offset: 0, id }),
      ).rejects.toMatchObject({ code: AppErrorCode.SCA_POLICY_NOT_FOUND });
    }
  });

  it('clamps limit and offset to what the app allows (Wazuh would take 100000)', async () => {
    const { sca, calls } = scaWith(ubuntu);
    await sca.listChecks('006', 'cis_ubuntu24-04', { limit: 5000, offset: -4 });
    await sca.listChecks('006', 'cis_ubuntu24-04', { limit: 0, offset: 7.9 });
    const sent = calls().filter((c) => c.url.pathname === UBUNTU_CHECKS);
    expect(sent[0]?.url.searchParams.get('limit')).toBe('100');
    expect(sent[0]?.url.searchParams.get('offset')).toBe('0');
    expect(sent[1]?.url.searchParams.get('limit')).toBe('1');
    expect(sent[1]?.url.searchParams.get('offset')).toBe('7');
  });

  it('returns the not-applicable checks with their reasons', async () => {
    const { sca } = scaWith({
      ...ubuntu,
      [UBUNTU_CHECKS]: { status: 200, body: fixture('checks-ubuntu-na.json') },
    });
    const page = await sca.listChecks('006', 'cis_ubuntu24-04', {
      limit: 20,
      offset: 0,
      result: 'not_applicable',
    });
    expect(page.total).toBe(53);
    expect(page.items.every((c) => c.result === 'not_applicable' && c.reason)).toBe(true);
  });

  it('reads Windows registry checks', async () => {
    const { sca } = scaWith({
      '/sca/004': { status: 200, body: fixture('policies-windows.json') },
      '/sca/004/checks/cis_win11_enterprise': { status: 200, body: fixture('checks-windows.json') },
    });
    const page = await sca.listChecks('004', 'cis_win11_enterprise', { limit: 20, offset: 0 });
    expect(page.total).toBe(482);
    expect(page.items.some((c) => c.targets.registry)).toBe(true);
  });

  it('says a policy is not found when the agent does not have it, without asking for checks', async () => {
    const { sca, calls } = scaWith({
      ...ubuntu,
      '/sca/006/checks/no_such_policy': { status: 200, body: fixture('unknown-policy.json') },
    });
    await expect(
      sca.listChecks('006', 'no_such_policy', { limit: 20, offset: 0 }),
    ).rejects.toMatchObject({ code: AppErrorCode.SCA_POLICY_NOT_FOUND });
    expect(calls().map((c) => c.url.pathname)).toEqual([UBUNTU]);
  });

  it('answers an empty page for a policy the agent has that has no matching checks', async () => {
    const { sca } = scaWith({
      ...ubuntu,
      [UBUNTU_CHECKS]: { status: 200, body: fixture('unknown-policy.json') },
    });
    await expect(
      sca.listChecks('006', 'cis_ubuntu24-04', { limit: 20, offset: 0, search: 'zzzz' }),
    ).resolves.toEqual({ items: [], total: 0 });
  });

  it('refuses a policy id that could change the URL, and an unknown agent', async () => {
    const { sca, calls } = scaWith(ubuntu);
    for (const id of ['../policies', 'a/b', 'a b', '', 'x'.repeat(65)]) {
      await expect(sca.listChecks('006', id, { limit: 1, offset: 0 })).rejects.toMatchObject({
        code: AppErrorCode.SCA_POLICY_NOT_FOUND,
      });
    }
    await expect(sca.listChecks('000', '../x', { limit: 1, offset: 0 })).rejects.toMatchObject({
      code: AppErrorCode.AGENT_NOT_FOUND,
    });
    expect(calls()).toHaveLength(0);

    const unknown = scaWith({
      '/sca/999': { status: 200, body: fixture('checks-unknown-agent.json') },
    });
    await expect(
      unknown.sca.listChecks('999', 'cis_ubuntu24-04', { limit: 1, offset: 0 }),
    ).rejects.toMatchObject({ code: AppErrorCode.AGENT_NOT_FOUND });
  });

  it('is unavailable when the checks reply is an HTTP error such as the limit refusal', async () => {
    const { sca } = scaWith({
      ...ubuntu,
      [UBUNTU_CHECKS]: { status: 400, body: fixture('limit-too-large.json') },
    });
    await expect(
      sca.listChecks('006', 'cis_ubuntu24-04', { limit: 20, offset: 0 }),
    ).rejects.toMatchObject({ code: AppErrorCode.AGENT_MANAGER_UNAVAILABLE });
  });

  it('drops unreadable checks but keeps the total Wazuh reported', async () => {
    const page = fixture('checks-ubuntu.json') as { data: { affected_items: unknown[] } };
    const items = [...page.data.affected_items.slice(0, 2), { id: 'x', title: 'bad' }];
    const { sca, warn } = scaWith({
      ...ubuntu,
      [UBUNTU_CHECKS]: {
        status: 200,
        body: { data: { affected_items: items, total_affected_items: 279, failed_items: [] } },
      },
    });
    const result = await sca.listChecks('006', 'cis_ubuntu24-04', { limit: 20, offset: 0 });
    expect(result.items).toHaveLength(2);
    expect(result.total).toBe(279);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('dropped 1 unreadable check'),
      expect.anything(),
    );
  });

  it('looks the policy up through the reader it was given', async () => {
    const policies = { listPolicies: vi.fn().mockResolvedValue([{ policyId: 'cis_ubuntu24-04' }]) };
    const { client, logger, calls } = scaWith(ubuntu);
    const sca = new WazuhAgentSca(client, policies, logger);
    await sca.listChecks('006', 'cis_ubuntu24-04', { limit: 1, offset: 0 });
    expect(policies.listPolicies).toHaveBeenCalledWith('006');
    // Only the checks call reached Wazuh.
    expect(calls().map((c) => c.url.pathname)).toEqual([UBUNTU_CHECKS]);
  });
});

describe('CachedAgentSca', () => {
  const inner = (): IAgentSca & {
    listPolicies: ReturnType<typeof vi.fn>;
    listChecks: ReturnType<typeof vi.fn>;
  } => ({
    listPolicies: vi.fn().mockResolvedValue([{ policyId: 'p' }]),
    listChecks: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  });

  it('caches policies and pages under the documented keys for the inventory TTL', async () => {
    const cache = new MemoryCache();
    const source = inner();
    const cached = new CachedAgentSca(source, cache);
    await cached.listPolicies('006');
    await cached.listPolicies('006');
    expect(source.listPolicies).toHaveBeenCalledTimes(1);
    await cached.listChecks('006', 'p', {
      limit: 20,
      offset: 40,
      result: 'failed',
      search: ' ssh ',
    });
    await cached.listChecks('006', 'p', { limit: 20, offset: 40, result: 'failed', search: 'ssh' });
    expect(source.listChecks).toHaveBeenCalledTimes(1);
    expect([...cache.values.keys()]).toEqual([
      'agent-inventory:006:sca:policies',
      'agent-inventory:006:sca:checks:p:20:40:failed:ssh',
    ]);
    expect(cache.ttls).toEqual([60, 60]);
  });

  it('keeps different filters, pages, policies and agents apart', async () => {
    const source = inner();
    const cached = new CachedAgentSca(source, new MemoryCache());
    const q = { limit: 20, offset: 0 };
    await cached.listChecks('006', 'p', q);
    await cached.listChecks('006', 'p', { ...q, result: 'passed' });
    await cached.listChecks('006', 'p', { ...q, offset: 20 });
    await cached.listChecks('006', 'p', { ...q, search: 'a:b' });
    await cached.listChecks('006', 'other', q);
    await cached.listChecks('006', 'p', { ...q, id: 7 });
    await cached.listChecks('004', 'p', q);
    expect(source.listChecks).toHaveBeenCalledTimes(7);
  });

  it('does not cache a failure', async () => {
    const source = inner();
    source.listPolicies.mockRejectedValueOnce(new Error('down'));
    const cached = new CachedAgentSca(source, new MemoryCache());
    await expect(cached.listPolicies('006')).rejects.toThrow('down');
    await expect(cached.listPolicies('006')).resolves.toHaveLength(1);
    expect(source.listPolicies).toHaveBeenCalledTimes(2);
  });

  it('wired as in the app, the policy lookup of later pages comes from the cache', async () => {
    const { client, logger, calls } = scaWith(ubuntu);
    const cache = new MemoryCache();
    const wired: IAgentSca = new CachedAgentSca(
      new WazuhAgentSca(client, { listPolicies: (id) => wired.listPolicies(id) }, logger),
      cache,
    );
    await wired.listChecks('006', 'cis_ubuntu24-04', { limit: 20, offset: 0 });
    // Policies and the page.
    expect(calls().map((c) => c.url.pathname)).toEqual([UBUNTU, UBUNTU_CHECKS]);
    await wired.listChecks('006', 'cis_ubuntu24-04', { limit: 20, offset: 20 });
    // Another page: policies came from the cache, so one more call.
    expect(calls()).toHaveLength(3);
    await wired.listChecks('006', 'cis_ubuntu24-04', { limit: 20, offset: 20 });
    // The same page again: no call.
    expect(calls()).toHaveLength(3);
    await expect(
      wired.listChecks('006', 'no_such_policy', { limit: 20, offset: 0 }),
    ).rejects.toMatchObject({ code: AppErrorCode.SCA_POLICY_NOT_FOUND });
    expect(calls()).toHaveLength(3);
  });
});
