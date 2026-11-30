import type {
  IAgentInventory,
  IInventoryQuery,
} from '../../../application/interfaces/services/agent-inventory.interface.ts';
import type {
  CacheKey,
  ICacheService,
} from '../../../application/interfaces/services/cache.service.interface.ts';
import type {
  IAgentHardware,
  IAgentNetwork,
  IAgentOs,
  IAgentProcess,
  IHotfix,
  IInstalledPackage,
  IInventoryPage,
  IOpenPort,
  OsFamily,
} from '../../../domain/types/agent-inventory.types.ts';

// Wazuh rescans an agent hourly by default, so a minute of staleness costs nothing, and it spares
// the manager the repeated calls of someone switching tabs or paging back and forth.
export const INVENTORY_CACHE_TTL_SECONDS = 60;

// The cache stores JSON, which turns dates into strings; these are the inventory's date fields.
const DATE_FIELDS = new Set(['scannedAt', 'startedAt']);

const reviveDates = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(reviveDates);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [
      key,
      DATE_FIELDS.has(key) && typeof field === 'string' ? new Date(field) : reviveDates(field),
    ]),
  );
};

// The search text is the user's: encoded so it can't run into the key's other parts.
const pageKey = (query: IInventoryQuery): string =>
  `${query.limit}:${query.offset}:${encodeURIComponent(query.search?.trim() ?? '')}`;

// Wraps the live inventory with a short cache. Only answers are cached: errors (unknown agent,
// manager down) always go back to Wazuh next time. A null answer (never connected) is cached too,
// wrapped so it isn't mistaken for a miss.
export class CachedAgentInventory implements IAgentInventory {
  constructor(
    private readonly _inner: IAgentInventory,
    private readonly _cache: ICacheService,
  ) {}

  getHardware(wazuhId: string): Promise<IAgentHardware | null> {
    return this.cached(wazuhId, 'hardware', () => this._inner.getHardware(wazuhId));
  }

  getOs(wazuhId: string): Promise<IAgentOs | null> {
    return this.cached(wazuhId, 'os', () => this._inner.getOs(wazuhId));
  }

  getNetwork(wazuhId: string): Promise<IAgentNetwork> {
    return this.cached(wazuhId, 'network', () => this._inner.getNetwork(wazuhId));
  }

  listPackages(
    wazuhId: string,
    query: IInventoryQuery,
  ): Promise<IInventoryPage<IInstalledPackage>> {
    return this.cached(wazuhId, `packages:${pageKey(query)}`, () =>
      this._inner.listPackages(wazuhId, query),
    );
  }

  listPorts(wazuhId: string, query: IInventoryQuery): Promise<IInventoryPage<IOpenPort>> {
    return this.cached(wazuhId, `ports:${pageKey(query)}`, () =>
      this._inner.listPorts(wazuhId, query),
    );
  }

  listProcesses(
    wazuhId: string,
    query: IInventoryQuery,
    family: OsFamily,
  ): Promise<IInventoryPage<IAgentProcess>> {
    return this.cached(wazuhId, `processes:${family}:${pageKey(query)}`, () =>
      this._inner.listProcesses(wazuhId, query, family),
    );
  }

  listHotfixes(wazuhId: string, query: IInventoryQuery): Promise<IInventoryPage<IHotfix>> {
    return this.cached(wazuhId, `hotfixes:${pageKey(query)}`, () =>
      this._inner.listHotfixes(wazuhId, query),
    );
  }

  private async cached<T>(wazuhId: string, part: string, load: () => Promise<T>): Promise<T> {
    const key: CacheKey = `agent-inventory:${encodeURIComponent(wazuhId)}:${part}`;
    const hit = await this._cache.get<{ value: unknown }>(key);
    if (hit) return reviveDates(hit.value) as T;
    const value = await load();
    await this._cache.set(key, { value }, INVENTORY_CACHE_TTL_SECONDS);
    return value;
  }
}
