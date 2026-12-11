import { INVENTORY_PAGE_MAX } from '../../../application/interfaces/services/agent-inventory.interface.ts';
import type {
  IAgentFim,
  IFimFileQuery,
} from '../../../application/interfaces/services/agent-fim.interface.ts';
import type { IFimFile, IFimScan, IFimWatchedPath } from '../../../domain/types/agent-fim.types.ts';
import type { IInventoryPage } from '../../../domain/types/agent-inventory.types.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import type { WazuhApiClient } from './wazuh-api.client.ts';
import { toFimFile, toFimScan } from './wazuh-fim.parsers.ts';

type Raw = Record<string, unknown>;

// Wazuh's error numbers, from its replies (tests/fixtures/wazuh-syscheck/README.md).
const WAZUH_AGENT_NOT_FOUND = 1701;
const WAZUH_AGENT_NOT_ACTIVE = 1707;
// "There is no database for agent ...": never connected (or unknown; the agent page asks Wazuh
// about the agent itself first).
const WAZUH_NO_AGENT_DB = 2007;
// "Action only available for active agents": live settings come from the agent itself.
const WAZUH_AGENT_NOT_ACTIVE_FOR_ACTION = 1740;

const WAZUH_AGENT_ID = /^\d{3,}$/;
const MANAGER_AGENT_ID = '000';

interface IWazuhList {
  error?: number;
  data?: {
    affected_items?: unknown;
    total_affected_items?: unknown;
    failed_items?: { error?: { code?: number } }[];
  };
}

const isRaw = (value: unknown): value is Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const notFound = (): AppError =>
  new AppError(AppErrorCode.AGENT_NOT_FOUND, ErrorMessage.AGENT_NOT_FOUND);

export class WazuhAgentFim implements IAgentFim {
  constructor(private readonly _api: WazuhApiClient) {}

  async listFiles(wazuhId: string, query: IFimFileQuery): Promise<IInventoryPage<IFimFile>> {
    const limit = Math.min(Math.max(Math.trunc(query.limit) || 1, 1), INVENTORY_PAGE_MAX);
    const offset = Math.max(Math.trunc(query.offset) || 0, 0);
    // Sorted by path, so paging doesn't skip or repeat files. Free text goes in `search` (part of
    // a path), never `q`, which is Wazuh's query language.
    const params: Record<string, string> = {
      limit: String(limit),
      offset: String(offset),
      sort: '+file',
    };
    if (query.search?.trim()) params.search = query.search.trim();
    if (query.file) params.file = query.file;

    const rows = await this.fetch(wazuhId, '', params);
    if (!rows) return { items: [], total: 0 };
    return {
      items: rows.items.map(toFimFile).filter((f): f is IFimFile => f !== null),
      total: rows.total,
    };
  }

  // A scan still running has no end yet. An agent that never scanned gets start and end both
  // null from Wazuh (a 200, not an error, checked live): that's "no scan" here.
  async getLastScan(wazuhId: string): Promise<IFimScan | null> {
    const rows = await this.fetch(wazuhId, '/last_scan');
    const first = rows?.items[0];
    const scan = first ? toFimScan(first) : null;
    return scan && (scan.startedAt || scan.endedAt) ? scan : null;
  }

  // PUT /syscheck?agents_list=<id>: Wazuh answers 200 and puts a refused agent in failed_items
  // (1701 unknown, 1707 not connected).
  async startScan(wazuhId: string): Promise<void> {
    this.checkId(wazuhId);
    const res = await this._api.request<IWazuhList>('PUT', '/syscheck', {
      query: { agents_list: wazuhId },
    });
    const data = res.body.data;
    const failed = data?.failed_items?.[0]?.error?.code;
    if (res.status === 200 && failed === WAZUH_AGENT_NOT_FOUND) throw notFound();
    if (res.status === 200 && failed === WAZUH_AGENT_NOT_ACTIVE) {
      throw new AppError(AppErrorCode.AGENT_NOT_ACTIVE, ErrorMessage.AGENT_NOT_ACTIVE);
    }
    const started = Array.isArray(data?.affected_items) && data.affected_items.includes(wazuhId);
    if (res.status !== 200 || !started) {
      throw this._api.unavailable('Starting a FIM scan failed', {
        status: res.status,
        error: res.body.error ?? null,
        wazuhId,
      });
    }
  }

  // GET /agents/{id}/config/syscheck/syscheck: the agent's settings as it runs them now, so a
  // path whose whodata failed shows "realtime" (checked live). Null when the agent isn't
  // connected (1740), since only a connected agent can answer.
  async getWatchedPaths(wazuhId: string): Promise<IFimWatchedPath[] | null> {
    this.checkId(wazuhId);
    const res = await this._api.request<{
      error?: number;
      data?: { syscheck?: { directories?: unknown } };
    }>('GET', `/agents/${wazuhId}/config/syscheck/syscheck`);
    if (res.body.error === WAZUH_AGENT_NOT_FOUND) throw notFound();
    if (res.body.error === WAZUH_AGENT_NOT_ACTIVE_FOR_ACTION) return null;
    const directories = res.body.data?.syscheck?.directories;
    if (res.status !== 200 || !Array.isArray(directories)) {
      throw this._api.unavailable('Reading the agent FIM settings failed', {
        status: res.status,
        error: res.body.error ?? null,
        wazuhId,
      });
    }
    return directories.filter(isRaw).flatMap((entry) =>
      typeof entry.dir === 'string'
        ? [
            {
              path: entry.dir,
              options: Array.isArray(entry.opts)
                ? entry.opts.filter((o): o is string => typeof o === 'string')
                : [],
            },
          ]
        : [],
    );
  }

  private checkId(wazuhId: string): void {
    if (!WAZUH_AGENT_ID.test(wazuhId) || wazuhId === MANAGER_AGENT_ID) throw notFound();
  }

  // Null when the agent has never connected (no FIM database yet).
  private async fetch(
    wazuhId: string,
    suffix: '' | '/last_scan',
    query: Record<string, string> = {},
  ): Promise<{ items: Raw[]; total: number } | null> {
    this.checkId(wazuhId);
    const res = await this._api.request<IWazuhList>('GET', `/syscheck/${wazuhId}${suffix}`, {
      query,
    });
    if (res.status === 400 && res.body.error === WAZUH_NO_AGENT_DB) return null;
    const data = res.body.data;
    const items = data?.affected_items;
    const total = data?.total_affected_items;
    if (res.status !== 200 || !Array.isArray(items) || typeof total !== 'number') {
      throw this._api.unavailable('Reading FIM data failed', {
        status: res.status,
        error: res.body.error ?? null,
        wazuhId,
      });
    }
    return { items: items.filter(isRaw), total };
  }
}
