import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { IWazuhRule } from '../../src/application/interfaces/services/wazuh-ruleset.interface.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';
import { CachedWazuhRuleset } from '../../src/infrastructure/integrations/wazuh/cached-wazuh-ruleset.ts';
import {
  WazuhApiClient,
  type IHttpRequest,
} from '../../src/infrastructure/integrations/wazuh/wazuh-api.client.ts';
import { WazuhRuleset } from '../../src/infrastructure/integrations/wazuh/wazuh-ruleset.ts';
import { PinoLogger, createRootLogger } from '../../src/infrastructure/logging/pino-logger.ts';

const recorded: unknown = JSON.parse(
  readFileSync(new URL('../fixtures/wazuh-rules/rules-sshd.json', import.meta.url), 'utf8'),
);

const memoryCache = () => {
  const values = new Map<string, unknown>();
  return {
    set: vi.fn(async (key: string, value: unknown) => void values.set(key, value)),
    setIfAbsent: async () => true,
    setIfPresent: async () => true,
    get: async <T>(key: string) => (values.get(key) as T) ?? null,
    delete: async (key: string) => void values.delete(key),
  };
};

const rulesetWith = (reply: (url: URL) => unknown, status = 200) => {
  const urls: URL[] = [];
  const transport = async ({ url }: IHttpRequest) => {
    if (url.pathname === '/security/user/authenticate') {
      return { status: 200, body: JSON.stringify({ data: { token: 'jwt' } }) };
    }
    urls.push(url);
    return { status, body: JSON.stringify(reply(url)) };
  };
  const logger = new PinoLogger(
    createRootLogger({ service: 'test', level: 'silent', pretty: false }),
  );
  const config = {
    baseUrl: 'https://wazuh-manager:55000',
    username: 'siemple-api',
    password: 'secret',
    caFile: undefined,
    tlsInsecure: false,
  };
  const client = new WazuhApiClient(config, memoryCache(), logger, transport);
  return { ruleset: new WazuhRuleset(client), urls };
};

const page = (items: unknown[], total = items.length) => ({
  data: { affected_items: items, total_affected_items: total },
});
const rule = (id: number, level: number, mitre: unknown, dir = 'ruleset/rules') => ({
  id,
  level,
  mitre,
  relative_dirname: dir,
});

describe('WazuhRuleset', () => {
  it("reads Wazuh's reply", async () => {
    const { ruleset, urls } = rulesetWith(() => ({
      data: { ...(recorded as { data: object }).data, total_affected_items: 8 },
    }));
    const rules = await ruleset.listTechniqueRules();
    expect(rules[0]).toEqual({ level: 5, mitreIds: ['T1110.001', 'T1021.004'] });
    expect(rules.every((r) => r.level >= 3 && r.mitreIds.length > 0)).toBe(true);
    expect(urls).toHaveLength(1);
    expect(urls[0]?.searchParams.get('status')).toBe('enabled');
    expect(urls[0]?.searchParams.get('sort')).toBe('+id');
  });

  it('leaves out rules without a technique, and those Wazuh never records', async () => {
    const { ruleset } = rulesetWith(() =>
      page([rule(1, 5, []), rule(2, 2, ['T1110']), rule(3, 3, ['T1078']), null, { id: 'x' }]),
    );
    expect(await ruleset.listTechniqueRules()).toEqual([{ level: 3, mitreIds: ['T1078'] }]);
  });

  it.each(['first', 'last'])(
    "uses only the site's version of an overwritten rule, listed %s",
    async (place) => {
      const pairs = [
        [rule(5710, 5, ['T1110']), rule(5710, 12, ['T1078'], 'etc/rules')],
        [rule(5712, 10, ['T1110']), rule(5712, 0, ['T1110'], 'etc/rules')],
      ];
      const items = pairs.flatMap((pair) => (place === 'first' ? [...pair].reverse() : pair));
      const { ruleset } = rulesetWith(() => page(items));
      expect(await ruleset.listTechniqueRules()).toEqual([{ level: 12, mitreIds: ['T1078'] }]);
    },
  );

  it('leaves out placeholders that stand for a technique', async () => {
    const { ruleset } = rulesetWith(() =>
      page([rule(1, 12, ['$(threat.software.id)']), rule(2, 12, ['$(x)', 'T1078.004'])]),
    );
    expect(await ruleset.listTechniqueRules()).toEqual([{ level: 12, mitreIds: ['T1078.004'] }]);
  });

  it('reads on when there are more rules than fit in one reply', async () => {
    const { ruleset, urls } = rulesetWith((url) => {
      const offset = Number(url.searchParams.get('offset'));
      return page([rule(offset + 1, 10, ['T1110'])], 10_001);
    });
    expect(await ruleset.listTechniqueRules()).toHaveLength(2);
    expect(urls.map((url) => url.searchParams.get('offset'))).toEqual(['0', '10000']);
  });

  it.each([
    ['a refusal', { title: 'Permission Denied', error: 4000 }, 403],
    ['a reply without rules', {}, 200],
    ['an empty ruleset', page([]), 200],
  ])('fails on %s instead of reporting no rules', async (_, body, status) => {
    const { ruleset } = rulesetWith(() => body, status);
    await expect(ruleset.listTechniqueRules()).rejects.toMatchObject({
      code: AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
    });
  });
});

describe('CachedWazuhRuleset', () => {
  it('asks Wazuh once in ten minutes, and never keeps an error', async () => {
    const rules: IWazuhRule[] = [{ level: 10, mitreIds: ['T1110'] }];
    const list = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(rules);
    const cache = memoryCache();
    const cached = new CachedWazuhRuleset({ listTechniqueRules: list }, cache);
    await expect(cached.listTechniqueRules()).rejects.toThrow('down');
    expect(await cached.listTechniqueRules()).toEqual(rules);
    expect(await cached.listTechniqueRules()).toEqual(rules);
    expect(list).toHaveBeenCalledTimes(2);
    expect(cache.set).toHaveBeenCalledExactlyOnceWith('wazuh:technique-rules', rules, 600);
  });
});
