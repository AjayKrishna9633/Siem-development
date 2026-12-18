import type {
  IAgentSca,
  IScaCheckQuery,
} from '../../../application/interfaces/services/agent-sca.interface.ts';
import type {
  CacheKey,
  ICacheService,
} from '../../../application/interfaces/services/cache.service.interface.ts';
import type { IInventoryPage } from '../../../domain/types/agent-inventory.types.ts';
import type { IScaCheck, IScaPolicy } from '../../../domain/types/agent-sca.types.ts';
import { INVENTORY_CACHE_TTL_SECONDS } from './cached-agent-inventory.ts';

// The same short cache as the inventory tabs. There is no scan marker: SCA has no "Scan now"
// (Wazuh has no endpoint for it), so a page can only change when the agent finishes its own scan.
const checksPart = (policyId: string, q: IScaCheckQuery): string =>
  [
    'checks',
    encodeURIComponent(policyId),
    q.limit,
    q.offset,
    q.result ?? '',
    encodeURIComponent(q.search?.trim() ?? ''),
    ...(q.id === undefined ? [] : [`id${q.id}`]),
  ].join(':');

export class CachedAgentSca implements IAgentSca {
  constructor(
    private readonly _inner: IAgentSca,
    private readonly _cache: ICacheService,
  ) {}

  listPolicies(wazuhId: string): Promise<IScaPolicy[]> {
    return this.cached(wazuhId, 'policies', () => this._inner.listPolicies(wazuhId));
  }

  listChecks(
    wazuhId: string,
    policyId: string,
    query: IScaCheckQuery,
  ): Promise<IInventoryPage<IScaCheck>> {
    return this.cached(wazuhId, checksPart(policyId, query), () =>
      this._inner.listChecks(wazuhId, policyId, query),
    );
  }

  // Only successes are stored: an error is thrown before the set.
  private async cached<T>(wazuhId: string, part: string, load: () => Promise<T>): Promise<T> {
    const key: CacheKey = `agent-inventory:${encodeURIComponent(wazuhId)}:sca:${part}`;
    const hit = await this._cache.get<{ value: T }>(key);
    if (hit) return hit.value;
    const value = await load();
    await this._cache.set(key, { value }, INVENTORY_CACHE_TTL_SECONDS);
    return value;
  }
}
