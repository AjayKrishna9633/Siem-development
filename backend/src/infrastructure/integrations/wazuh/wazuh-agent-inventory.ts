import {
  INVENTORY_PAGE_MAX,
  type IAgentInventory,
  type IInventoryQuery,
} from '../../../application/interfaces/services/agent-inventory.interface.ts';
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
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import type { WazuhApiClient } from './wazuh-api.client.ts';
import {
  toHardware,
  toHotfix,
  toNetwork,
  toOs,
  toPackage,
  toPort,
  toProcess,
} from './wazuh-syscollector.parsers.ts';

type Raw = Record<string, unknown>;

// Wazuh's own error numbers, from its replies (checked against a real 4.14 manager).
const WAZUH_AGENT_NOT_FOUND = 1701;
// "There is no database for agent 003": the agent has never connected, so it has no inventory.
const WAZUH_NO_AGENT_DB = 2007;

const WAZUH_AGENT_ID = /^\d{3,}$/;
const MANAGER_AGENT_ID = '000';
// The network lists aren't paged in the UI; one call of Wazuh's default page covers any real host.
const NETWORK_ROWS = 500;

type Section =
  | 'hardware'
  | 'os'
  | 'netiface'
  | 'netaddr'
  | 'netproto'
  | 'packages'
  | 'ports'
  | 'processes'
  | 'hotfixes';

// A stable order, so paging doesn't skip or repeat rows between calls.
const SORT: Partial<Record<Section, string>> = {
  packages: '+name',
  processes: '+name',
  hotfixes: '+hotfix',
};

interface IWazuhSyscollector {
  error?: number;
  data?: {
    affected_items?: unknown;
    total_affected_items?: unknown;
    failed_items?: { error?: { code?: number } }[];
  };
}

interface IRows {
  items: Raw[];
  total: number;
}

const isRaw = (value: unknown): value is Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const notNull = <T>(value: T | null): value is T => value !== null;

export class WazuhAgentInventory implements IAgentInventory {
  constructor(private readonly _api: WazuhApiClient) {}

  async getHardware(wazuhId: string): Promise<IAgentHardware | null> {
    const rows = await this.fetch(wazuhId, 'hardware');
    const first = rows?.items[0];
    return first ? toHardware(first) : null;
  }

  async getOs(wazuhId: string): Promise<IAgentOs | null> {
    const rows = await this.fetch(wazuhId, 'os');
    const first = rows?.items[0];
    return first ? toOs(first) : null;
  }

  async getNetwork(wazuhId: string): Promise<IAgentNetwork> {
    const query = { limit: String(NETWORK_ROWS) };
    const [ifaces, addrs, protos] = await Promise.all([
      this.fetch(wazuhId, 'netiface', query),
      this.fetch(wazuhId, 'netaddr', query),
      this.fetch(wazuhId, 'netproto', query),
    ]);
    const lists = [ifaces, addrs, protos];
    const truncated = lists.some((rows) => rows !== null && rows.total > rows.items.length);
    return toNetwork(ifaces?.items ?? [], addrs?.items ?? [], protos?.items ?? [], truncated);
  }

  listPackages(
    wazuhId: string,
    query: IInventoryQuery,
  ): Promise<IInventoryPage<IInstalledPackage>> {
    return this.page(wazuhId, 'packages', query, toPackage);
  }

  listPorts(wazuhId: string, query: IInventoryQuery): Promise<IInventoryPage<IOpenPort>> {
    return this.page(wazuhId, 'ports', query, toPort);
  }

  listProcesses(
    wazuhId: string,
    query: IInventoryQuery,
    family: OsFamily,
  ): Promise<IInventoryPage<IAgentProcess>> {
    return this.page(wazuhId, 'processes', query, (raw) => toProcess(raw, family));
  }

  listHotfixes(wazuhId: string, query: IInventoryQuery): Promise<IInventoryPage<IHotfix>> {
    return this.page(wazuhId, 'hotfixes', query, toHotfix);
  }

  private async page<T>(
    wazuhId: string,
    section: Section,
    query: IInventoryQuery,
    parse: (raw: Raw) => T | null,
  ): Promise<IInventoryPage<T>> {
    // The use case validates the query; clamping here keeps a bad caller within Wazuh's limits.
    const limit = Math.min(Math.max(Math.trunc(query.limit) || 1, 1), INVENTORY_PAGE_MAX);
    const offset = Math.max(Math.trunc(query.offset) || 0, 0);
    const params: Record<string, string> = { limit: String(limit), offset: String(offset) };
    const sort = SORT[section];
    if (sort) params.sort = sort;
    // Free text goes in `search`, never `q`: q is Wazuh's query language, so user text there would
    // be parsed as syntax.
    const search = query.search?.trim();
    if (search) params.search = search;

    const rows = await this.fetch(wazuhId, section, params);
    if (!rows) return { items: [], total: 0 };
    return { items: rows.items.map(parse).filter(notNull), total: rows.total };
  }

  // Null when the agent has never connected. Wazuh rejects parameters an endpoint doesn't know
  // (hardware and os take no limit), so each caller passes only what its endpoint accepts.
  private async fetch(
    wazuhId: string,
    section: Section,
    query: Record<string, string> = {},
  ): Promise<IRows | null> {
    if (!WAZUH_AGENT_ID.test(wazuhId) || wazuhId === MANAGER_AGENT_ID) throw notFound();

    const path = `/syscollector/${wazuhId}/${section}`;
    const res = await this._api.request<IWazuhSyscollector>('GET', path, { query });
    if (res.status === 400 && res.body.error === WAZUH_NO_AGENT_DB) return null;

    const data = res.body.data;
    if (
      res.status === 200 &&
      data?.failed_items?.some((item) => item.error?.code === WAZUH_AGENT_NOT_FOUND)
    ) {
      throw notFound();
    }
    const items = data?.affected_items;
    const total = data?.total_affected_items;
    if (res.status !== 200 || !Array.isArray(items) || typeof total !== 'number') {
      throw this._api.unavailable('Reading inventory failed', {
        section,
        status: res.status,
        error: res.body.error ?? null,
        wazuhId,
      });
    }
    return { items: items.filter(isRaw), total };
  }
}

const notFound = (): AppError =>
  new AppError(AppErrorCode.AGENT_NOT_FOUND, ErrorMessage.AGENT_NOT_FOUND);
