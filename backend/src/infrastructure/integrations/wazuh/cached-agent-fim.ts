import type {
  IAgentFim,
  IFimFileQuery,
} from '../../../application/interfaces/services/agent-fim.interface.ts';
import type {
  CacheKey,
  ICacheService,
} from '../../../application/interfaces/services/cache.service.interface.ts';
import type { IFimFile, IFimScan, IFimWatchedPath } from '../../../domain/types/agent-fim.types.ts';
import type { IInventoryPage } from '../../../domain/types/agent-inventory.types.ts';
import { INVENTORY_CACHE_TTL_SECONDS } from './cached-agent-inventory.ts';

// The same short cache as the inventory tabs. Every key carries the agent's scan marker: Scan now
// sets a new one, so all of that agent's cached pages are bypassed at once and the next read
// shows the new scan (cache keys can't be deleted by prefix).
const pageKey = (q: IFimFileQuery): string =>
  [
    q.limit,
    q.offset,
    encodeURIComponent(q.search?.trim() ?? ''),
    encodeURIComponent(q.file ?? ''),
  ].join(':');

export class CachedAgentFim implements IAgentFim {
  constructor(
    private readonly _inner: IAgentFim,
    private readonly _cache: ICacheService,
  ) {}

  async listFiles(wazuhId: string, query: IFimFileQuery): Promise<IInventoryPage<IFimFile>> {
    return this.cached(wazuhId, `files:${pageKey(query)}`, () =>
      this._inner.listFiles(wazuhId, query),
    );
  }

  // Not cached: after Scan now the page polls it to see the scan finish, and it's one small call.
  getLastScan(wazuhId: string): Promise<IFimScan | null> {
    return this._inner.getLastScan(wazuhId);
  }

  async startScan(wazuhId: string): Promise<void> {
    await this._inner.startScan(wazuhId);
    await this._cache.set(this.markerKey(wazuhId), Date.now(), INVENTORY_CACHE_TTL_SECONDS);
  }

  // Cached like the tabs: the settings only change when the agent restarts.
  async getWatchedPaths(wazuhId: string): Promise<IFimWatchedPath[] | null> {
    return this.cached(wazuhId, 'watched-paths', () => this._inner.getWatchedPaths(wazuhId));
  }

  private markerKey(wazuhId: string): CacheKey {
    return `agent-inventory:${encodeURIComponent(wazuhId)}:fim-scan-marker`;
  }

  private async cached<T>(wazuhId: string, part: string, load: () => Promise<T>): Promise<T> {
    const marker = (await this._cache.get<number>(this.markerKey(wazuhId))) ?? 0;
    const key: CacheKey = `agent-inventory:${encodeURIComponent(wazuhId)}:fim:${marker}:${part}`;
    const hit = await this._cache.get<{ value: T }>(key);
    if (hit) return hit.value;
    const value = await load();
    await this._cache.set(key, { value }, INVENTORY_CACHE_TTL_SECONDS);
    return value;
  }
}
