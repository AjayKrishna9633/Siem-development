import type {
  IWazuhRule,
  IWazuhRuleset,
} from '../../../application/interfaces/services/wazuh-ruleset.interface.ts';
import { MITRE_TECHNIQUE_ID } from '../../../domain/constants/events.ts';
import type { WazuhApiClient } from './wazuh-api.client.ts';

// All of Wazuh's own rules (about 4,500) fit in one request. Smaller pages are much slower,
// because the manager reads every rule file for each request.
const PAGE_SIZE = 10_000;
const MAX_PAGES = 10;
// Wazuh doesn't record matches below this level (log_alert_level, 3 unless changed).
const MIN_RECORDED_LEVEL = 3;
const SITE_RULES_DIR = 'etc/rules';

interface IRawRule {
  id?: unknown;
  level?: unknown;
  mitre?: unknown;
  relative_dirname?: unknown;
}

interface IWazuhRules {
  data?: { affected_items?: unknown; total_affected_items?: unknown };
}

// A rule can hold a placeholder instead, such as "$(threat.software.id)", filled in per event.
const isTechniqueId = (value: unknown): value is string =>
  typeof value === 'string' && MITRE_TECHNIQUE_ID.test(value);

const isRawRule = (value: unknown): value is IRawRule =>
  value !== null && typeof value === 'object';

export class WazuhRuleset implements IWazuhRuleset {
  constructor(private readonly _api: WazuhApiClient) {}

  async listTechniqueRules(): Promise<IWazuhRule[]> {
    const rules = new Map<number, IWazuhRule & { site: boolean }>();
    for (const { id, level, mitre, relative_dirname } of await this.readAll()) {
      if (typeof id !== 'number' || typeof level !== 'number') continue;
      const site = relative_dirname === SITE_RULES_DIR;
      // A rule the site has overwritten is listed twice, and only the site's version runs.
      if (rules.get(id)?.site && !site) continue;
      const mitreIds = Array.isArray(mitre) ? mitre.filter(isTechniqueId) : [];
      rules.set(id, { level, mitreIds, site });
    }
    // Filtered last: an overwrite can be what takes a rule below the level.
    return [...rules.values()]
      .filter(({ level, mitreIds }) => level >= MIN_RECORDED_LEVEL && mitreIds.length > 0)
      .map(({ level, mitreIds }) => ({ level, mitreIds }));
  }

  private async readAll(): Promise<IRawRule[]> {
    const rules: IRawRule[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data } = await this._api.get<IWazuhRules>('/rules', {
        status: 'enabled',
        select: 'id,level,mitre,relative_dirname',
        sort: '+id',
        limit: String(PAGE_SIZE),
        offset: String(page * PAGE_SIZE),
      });
      const items = data?.affected_items;
      const total = data?.total_affected_items;
      // An empty ruleset would show every technique as undetected; Wazuh always has rules.
      if (!Array.isArray(items) || typeof total !== 'number' || total === 0) {
        throw this._api.unavailable('Reading the rules failed');
      }
      rules.push(...items.filter(isRawRule));
      if ((page + 1) * PAGE_SIZE >= total) break;
    }
    return rules;
  }
}
