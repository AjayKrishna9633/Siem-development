import { beforeEach, describe, expect, it } from 'vitest';
import type { ICacheService } from '../../src/application/interfaces/services/cache.service.interface.ts';
import { CachedAgentInventory } from '../../src/infrastructure/integrations/wazuh/cached-agent-inventory.ts';
import {
  FakeAgentInventory,
  SCANNED_AT,
  makeAgentData,
  makePackage,
  makeProcess,
} from '../helpers/fake-agent-inventory.ts';
import { INVENTORY_CACHE_TTL_SECONDS } from '../../src/infrastructure/integrations/wazuh/wazuh.constants.ts';

// Stores JSON like Redis does, so dates come back as strings unless the wrapper revives them.
class JsonCache implements ICacheService {
  readonly values = new Map<string, { json: string; ttl: number }>();
  async set<T>(key: string, value: T, ttl: number): Promise<void> {
    this.values.set(key, { json: JSON.stringify(value), ttl });
  }
  async setIfAbsent<T>(key: string, value: T, ttl: number): Promise<boolean> {
    if (this.values.has(key)) return false;
    await this.set(key, value, ttl);
    return true;
  }
  async setIfPresent<T>(key: string, value: T, ttl: number): Promise<boolean> {
    if (!this.values.has(key)) return false;
    await this.set(key, value, ttl);
    return true;
  }
  async get<T>(key: string): Promise<T | null> {
    const hit = this.values.get(key);
    return hit ? (JSON.parse(hit.json) as T) : null;
  }
  async delete(key: string): Promise<void> {
    this.values.delete(key);
  }
}

const PAGE = { limit: 50, offset: 0 };

describe('the inventory cache', () => {
  let inner: FakeAgentInventory;
  let cache: JsonCache;
  let inventory: CachedAgentInventory;

  beforeEach(() => {
    inner = new FakeAgentInventory();
    cache = new JsonCache();
    inventory = new CachedAgentInventory(inner, cache);
    inner.agents.set(
      '001',
      makeAgentData({
        packages: [makePackage('bash'), makePackage('curl')],
        processes: [makeProcess(1, 'systemd')],
      }),
    );
  });

  it('asks Wazuh once per minute for the same answer', async () => {
    const first = await inventory.getHardware('001');
    const second = await inventory.getHardware('001');
    expect(second).toEqual(first);
    expect(inner.calls.map((c) => c.method)).toEqual(['getHardware']);
    expect([...cache.values.values()].map((v) => v.ttl)).toEqual([INVENTORY_CACHE_TTL_SECONDS]);
  });

  it('gives cached answers back with real dates', async () => {
    await inventory.listProcesses('001', PAGE, 'linux');
    const cached = await inventory.listProcesses('001', PAGE, 'linux');
    expect(cached.items[0]?.scannedAt).toBeInstanceOf(Date);
    expect(cached.items[0]?.scannedAt).toEqual(SCANNED_AT);
    expect(cached.items[0]?.startedAt).toBeInstanceOf(Date);
    expect((await inventory.getOs('001'))?.scannedAt).toBeInstanceOf(Date);
    expect((await inventory.getOs('001'))?.scannedAt).toEqual(SCANNED_AT);
  });

  it('keeps each page, search, agent and OS family apart', async () => {
    await inventory.listPackages('001', PAGE);
    await inventory.listPackages('001', { limit: 50, offset: 50 });
    await inventory.listPackages('001', { limit: 10, offset: 0 });
    await inventory.listPackages('001', { ...PAGE, search: 'bash' });
    await inventory.listPackages('001', { ...PAGE, search: 'curl' });
    await inventory.listProcesses('001', PAGE, 'linux');
    await inventory.listProcesses('001', PAGE, 'windows');
    expect(inner.calls).toHaveLength(7);

    const searched = await inventory.listPackages('001', { ...PAGE, search: 'bash' });
    expect(searched.items.map((p) => p.name)).toEqual(['bash']);
    expect(inner.calls).toHaveLength(7);
  });

  it("doesn't let the search text run into the rest of the key", async () => {
    await inventory.listPackages('001', { ...PAGE, search: 'a:1:b' });
    expect([...cache.values.keys()]).toEqual(['agent-inventory:001:packages:50:0:a%3A1%3Ab']);
  });

  it('caches "no inventory yet" without mistaking it for a miss', async () => {
    inner.neverConnected.add('003');
    expect(await inventory.getHardware('003')).toBeNull();
    expect(await inventory.getHardware('003')).toBeNull();
    expect(inner.calls).toHaveLength(1);
  });

  it('never caches errors: an unknown agent or a down manager is asked again', async () => {
    await expect(inventory.getOs('999')).rejects.toMatchObject({ code: 'AGENT_NOT_FOUND' });
    await expect(inventory.getOs('999')).rejects.toMatchObject({ code: 'AGENT_NOT_FOUND' });
    inner.down = true;
    await expect(inventory.getNetwork('001')).rejects.toMatchObject({
      code: 'AGENT_MANAGER_UNAVAILABLE',
    });
    inner.down = false;
    expect((await inventory.getNetwork('001')).interfaces).toEqual([]);
    expect(inner.calls).toHaveLength(4);
    expect(cache.values.size).toBe(1);
  });
});
