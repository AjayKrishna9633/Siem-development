import type {
  CacheKey,
  ICacheService,
} from '../../../application/interfaces/services/cache.service.interface.ts';
import type {
  IWazuhRule,
  IWazuhRuleset,
} from '../../../application/interfaces/services/wazuh-ruleset.interface.ts';
import { RULESET_CACHE_TTL_SECONDS } from './wazuh.constants.ts';

const KEY: CacheKey = 'wazuh:technique-rules';

export class CachedWazuhRuleset implements IWazuhRuleset {
  constructor(
    private readonly _inner: IWazuhRuleset,
    private readonly _cache: ICacheService,
  ) {}

  // Only successes are stored: an error is thrown before the set.
  async listTechniqueRules(): Promise<IWazuhRule[]> {
    const hit = await this._cache.get<IWazuhRule[]>(KEY);
    if (hit) return hit;
    const rules = await this._inner.listTechniqueRules();
    await this._cache.set(KEY, rules, RULESET_CACHE_TTL_SECONDS);
    return rules;
  }
}
