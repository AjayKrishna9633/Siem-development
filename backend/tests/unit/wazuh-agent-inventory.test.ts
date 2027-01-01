import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ICacheService } from '../../src/application/interfaces/services/cache.service.interface.ts';
import {
  WazuhApiClient,
  type IHttpRequest,
  type IHttpResponse,
} from '../../src/infrastructure/integrations/wazuh/wazuh-api.client.ts';
import { WazuhAgentInventory } from '../../src/infrastructure/integrations/wazuh/wazuh-agent-inventory.ts';
import { PinoLogger, createRootLogger } from '../../src/infrastructure/logging/pino-logger.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';

type Raw = Record<string, unknown>;
interface IReply {
  status: number;
  body: unknown;
}

const FIXTURES = new URL('../fixtures/wazuh-syscollector/', import.meta.url);
const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`${name}.json`, FIXTURES), 'utf8')) as {
    data: { affected_items: Raw[]; total_affected_items: number };
  };
const ok = (name: string): IReply => ({ status: 200, body: fixture(name) });

// The fixtures keep one row of each shape but the real total. This serves `total` rows made from
// them, honouring limit and offset the way Wazuh does, so paging can be walked end to end.
const pagedList = (name: string, key: 'name' | 'hotfix' = 'name') => {
  const { affected_items: shapes, total_affected_items: total } = fixture(name).data;
  const all = Array.from({ length: total }, (_, i) => ({
    ...shapes[i % shapes.length],
    [key]: `row-${String(i).padStart(5, '0')}`,
    ...('pid' in (shapes[0] ?? {}) && { pid: String(i + 1) }),
  }));
  return (url: URL): IReply => {
    const limit = Number(url.searchParams.get('limit') ?? 500);
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const items = all.slice(offset, offset + limit);
    return {
      status: 200,
      body: { data: { affected_items: items, total_affected_items: total, failed_items: [] } },
    };
  };
};

const NEVER_CONNECTED: IReply = { status: 400, body: fixture('never-connected') };
const UNKNOWN_AGENT: IReply = { status: 200, body: fixture('agent-not-found') };

class MemoryCache implements ICacheService {
  private readonly _values = new Map<string, unknown>();
  async set<T>(key: string, value: T): Promise<void> {
    this._values.set(key, value);
  }
  async setIfAbsent<T>(key: string, value: T): Promise<boolean> {
    if (this._values.has(key)) return false;
    this._values.set(key, value);
    return true;
  }
  async setIfPresent<T>(key: string, value: T): Promise<boolean> {
    if (!this._values.has(key)) return false;
    this._values.set(key, value);
    return true;
  }
  async get<T>(key: string): Promise<T | null> {
    return (this._values.get(key) as T) ?? null;
  }
  async delete(key: string): Promise<void> {
    this._values.delete(key);
  }
}

// Answers each path (after /syscollector/<id>/) from `routes`; the login is answered automatically.
const inventoryWith = (routes: Record<string, IReply | ((url: URL) => IReply)>) => {
  const sent: IHttpRequest[] = [];
  const transport = async (req: IHttpRequest): Promise<IHttpResponse> => {
    if (req.url.pathname === '/security/user/authenticate') {
      return { status: 200, body: JSON.stringify({ data: { token: 'jwt' } }) };
    }
    sent.push(req);
    const section = req.url.pathname.split('/').pop() ?? '';
    const route = routes[section] ?? routes['*'];
    if (!route) throw new Error(`unexpected call ${req.url.pathname}`);
    const reply = typeof route === 'function' ? route(req.url) : route;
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
  const params = (i = 0) => Object.fromEntries(sent[i]?.url.searchParams ?? []);
  return { inventory: new WazuhAgentInventory(client), sent, params };
};

const rejectsWith = async (promise: Promise<unknown>, code: AppErrorCode) => {
  await expect(promise).rejects.toMatchObject({ code });
};

describe('WazuhAgentInventory hardware and os', () => {
  it('reads one row and sends no parameters, which these endpoints reject', async () => {
    const { inventory, sent } = inventoryWith({
      hardware: ok('windows-hardware'),
      os: ok('windows-os'),
    });
    await expect(inventory.getHardware('001')).resolves.toMatchObject({ cpuCores: 12 });
    await expect(inventory.getOs('001')).resolves.toMatchObject({
      family: 'windows',
      displayVersion: '25H2',
    });
    expect(sent.map((r) => r.url.pathname)).toEqual([
      '/syscollector/001/hardware',
      '/syscollector/001/os',
    ]);
    expect(sent.every((r) => r.method === 'GET' && r.url.search === '')).toBe(true);
  });
});

describe('WazuhAgentInventory paging', () => {
  const walk = async <T>(fetchPage: (offset: number) => Promise<{ items: T[]; total: number }>) => {
    const seen: T[] = [];
    let total = Infinity;
    for (let offset = 0; offset < total; offset += 100) {
      const page = await fetchPage(offset);
      total = page.total;
      seen.push(...page.items);
    }
    return { seen, total };
  };

  it('pages through all 2116 packages of the Ubuntu host, 100 at a time, sorted by name', async () => {
    const { inventory, sent } = inventoryWith({ packages: pagedList('linux-host-packages') });
    const { seen, total } = await walk((offset) =>
      inventory.listPackages('002', { limit: 100, offset }),
    );
    expect(total).toBe(2116);
    expect(new Set(seen.map((p) => p.name)).size).toBe(2116);
    expect(sent).toHaveLength(22);
    sent.forEach((req, i) =>
      expect(Object.fromEntries(req.url.searchParams)).toEqual({
        limit: '100',
        offset: String(i * 100),
        sort: '+name',
      }),
    );
  });

  it('pages through all 375 Windows processes, with Windows memory units', async () => {
    const { inventory, sent } = inventoryWith({ processes: pagedList('windows-processes') });
    const { seen, total } = await walk((offset) =>
      inventory.listProcesses('001', { limit: 100, offset }, 'windows'),
    );
    expect(total).toBe(375);
    expect(new Set(seen.map((p) => p.pid)).size).toBe(375);
    expect(sent).toHaveLength(4);
    expect(seen.every((p) => p.user === null && p.vmSizeBytes !== null)).toBe(true);
  });

  it('pages through all 492 Linux processes, with Linux memory units', async () => {
    const { inventory } = inventoryWith({ processes: pagedList('linux-host-processes') });
    const { seen } = await walk((offset) =>
      inventory.listProcesses('002', { limit: 100, offset }, 'linux'),
    );
    expect(seen).toHaveLength(492);
    expect(seen.every((p) => p.user !== null)).toBe(true);
  });

  it('pages through all 130 Windows ports, unsorted', async () => {
    const { inventory, params } = inventoryWith({ ports: pagedList('windows-ports') });
    const { seen } = await walk((offset) => inventory.listPorts('001', { limit: 100, offset }));
    expect(seen).toHaveLength(130);
    expect(params(1)).toEqual({ limit: '100', offset: '100' });
  });

  it('sorts hotfixes by KB number', async () => {
    const { inventory, params } = inventoryWith({ hotfixes: ok('windows-hotfixes') });
    const page = await inventory.listHotfixes('001', { limit: 50, offset: 0 });
    expect(page.total).toBe(21);
    expect(page.items).toHaveLength(21);
    expect(params()).toEqual({ limit: '50', offset: '0', sort: '+hotfix' });
  });

  it('sends free text as search, trimmed, and never q', async () => {
    const { inventory, params } = inventoryWith({ packages: ok('windows-packages') });
    await inventory.listPackages('001', { limit: 10, offset: 0, search: '  python  ' });
    await inventory.listPackages('001', { limit: 10, offset: 0, search: '   ' });
    expect(params(0)).toEqual({ limit: '10', offset: '0', sort: '+name', search: 'python' });
    expect(params(1)).toEqual({ limit: '10', offset: '0', sort: '+name' });
  });

  // The Files tab asks this way whether diff is installed (fixtures recorded with
  // select=name,version,format, so other fields are missing).
  it('finds diffutils on Ubuntu and Rocky, and nothing for a missing package', async () => {
    for (const name of ['linux-deb-packages-diffutils', 'linux-rpm-packages-diffutils']) {
      const { inventory } = inventoryWith({ packages: ok(name) });
      const page = await inventory.listPackages('001', { limit: 100, offset: 0, search: 'x' });
      expect(page.items.map((p) => p.name)).toEqual(['diffutils']);
    }
    const { inventory } = inventoryWith({ packages: ok('packages-not-found') });
    expect(
      (await inventory.listPackages('001', { limit: 100, offset: 0, search: 'x' })).total,
    ).toBe(0);
  });

  it('keeps limit within 1 to 100 and offset at 0 or more', async () => {
    const { inventory, params } = inventoryWith({ ports: ok('windows-ports') });
    await inventory.listPorts('001', { limit: 100000, offset: -5 });
    await inventory.listPorts('001', { limit: 0, offset: Number.NaN });
    expect(params(0)).toMatchObject({ limit: '100', offset: '0' });
    expect(params(1)).toMatchObject({ limit: '1', offset: '0' });
  });
});

describe('WazuhAgentInventory network', () => {
  it('fetches the three lists and joins them by interface', async () => {
    const { inventory, sent } = inventoryWith({
      netiface: ok('windows-netiface'),
      netaddr: ok('windows-netaddr'),
      netproto: ok('windows-netproto'),
    });
    const network = await inventory.getNetwork('001');
    expect(network.truncated).toBe(false);
    expect(network.interfaces).toHaveLength(8);
    expect(network.interfaces.find((i) => i.name === 'Wi-Fi')?.protocols).toContainEqual({
      protocol: 'ipv4',
      gateway: '10.20.24.1',
      dhcp: 'disabled',
    });
    expect(sent.map((r) => r.url.searchParams.get('limit'))).toEqual(['500', '500', '500']);
  });

  it('says so when Wazuh holds more rows than one call returns', async () => {
    const big = fixture('linux-host-netaddr');
    big.data.total_affected_items = 900;
    const { inventory } = inventoryWith({
      netiface: ok('linux-host-netiface'),
      netaddr: { status: 200, body: big },
      netproto: ok('linux-host-netproto'),
    });
    await expect(inventory.getNetwork('002')).resolves.toMatchObject({ truncated: true });
  });
});

describe('WazuhAgentInventory errors', () => {
  it('returns no inventory for an agent that has never connected (2007)', async () => {
    const { inventory } = inventoryWith({ '*': NEVER_CONNECTED });
    await expect(inventory.getHardware('003')).resolves.toBeNull();
    await expect(inventory.getOs('003')).resolves.toBeNull();
    await expect(inventory.getNetwork('003')).resolves.toEqual({
      interfaces: [],
      truncated: false,
    });
    await expect(inventory.listPackages('003', { limit: 10, offset: 0 })).resolves.toEqual({
      items: [],
      total: 0,
    });
    await expect(
      inventory.listProcesses('003', { limit: 10, offset: 0 }, 'unknown'),
    ).resolves.toEqual({ items: [], total: 0 });
  });

  it('turns an unknown agent (1701 inside a 200) into AGENT_NOT_FOUND', async () => {
    const { inventory } = inventoryWith({ '*': UNKNOWN_AGENT });
    await rejectsWith(inventory.getOs('999'), AppErrorCode.AGENT_NOT_FOUND);
    await rejectsWith(
      inventory.listPorts('999', { limit: 10, offset: 0 }),
      AppErrorCode.AGENT_NOT_FOUND,
    );
  });

  it.each(['abc', '1', '000', '../001', '001/os'])(
    'rejects id %j as AGENT_NOT_FOUND without calling Wazuh',
    async (id) => {
      const { inventory, sent } = inventoryWith({});
      await rejectsWith(inventory.getHardware(id), AppErrorCode.AGENT_NOT_FOUND);
      expect(sent).toHaveLength(0);
    },
  );

  it.each([
    ['another 400', { status: 400, body: fixture('limit-too-large') }],
    ['a 500', { status: 500, body: { title: 'Internal Error' } }],
    ['a 200 without items', { status: 200, body: { data: {}, error: 0 } }],
  ])('turns %s into AGENT_MANAGER_UNAVAILABLE', async (_name, reply) => {
    const { inventory } = inventoryWith({ '*': reply });
    await rejectsWith(
      inventory.listPackages('001', { limit: 10, offset: 0 }),
      AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
    );
  });
});
