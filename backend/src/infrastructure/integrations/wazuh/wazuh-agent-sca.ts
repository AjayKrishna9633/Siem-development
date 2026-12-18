import { INVENTORY_PAGE_MAX } from '../../../application/interfaces/services/agent-inventory.interface.ts';
import type {
  IAgentSca,
  IScaCheckQuery,
} from '../../../application/interfaces/services/agent-sca.interface.ts';
import type { ILogger } from '../../../application/interfaces/services/logger.interface.ts';
import { SCA_POLICY_ID } from '../../../domain/constants/sca-frameworks.ts';
import type { IInventoryPage } from '../../../domain/types/agent-inventory.types.ts';
import type { IScaCheck, IScaPolicy, ScaResult } from '../../../domain/types/agent-sca.types.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import type { WazuhApiClient } from './wazuh-api.client.ts';
import { toScaCheck, toScaPolicy } from './wazuh-sca.parsers.ts';

type Raw = Record<string, unknown>;

// Wazuh's error numbers, from its replies (tests/fixtures/wazuh-sca/README.md). Wazuh answers
// 200 for an unknown agent and puts the error in failed_items.
const WAZUH_AGENT_NOT_FOUND = 1701;
// "There is no database for agent ...": never connected. Seen for syscheck; not confirmed for
// SCA, since no such agent was available to test.
const WAZUH_NO_AGENT_DB = 2007;

const WAZUH_AGENT_ID = /^\d{3,}$/;
const MANAGER_AGENT_ID = '000';

// Wazuh's names for the result filter.
const WAZUH_RESULT: Record<ScaResult, string> = {
  passed: 'passed',
  failed: 'failed',
  not_applicable: 'not applicable',
};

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

const agentNotFound = (): AppError =>
  new AppError(AppErrorCode.AGENT_NOT_FOUND, ErrorMessage.AGENT_NOT_FOUND);

const policyNotFound = (): AppError =>
  new AppError(AppErrorCode.SCA_POLICY_NOT_FOUND, ErrorMessage.SCA_POLICY_NOT_FOUND);

export class WazuhAgentSca implements IAgentSca {
  // `policies` is where listChecks looks up the agent's policies to tell a missing policy from
  // an empty one (Wazuh answers both with an empty 200). Giving it the cached reader saves a
  // Wazuh call on most pages; it defaults to this class's own listPolicies.
  constructor(
    private readonly _api: WazuhApiClient,
    private readonly _policies: Pick<IAgentSca, 'listPolicies'> = {
      listPolicies: (id) => this.listPolicies(id),
    },
    private readonly _logger?: ILogger,
  ) {}

  async listPolicies(wazuhId: string): Promise<IScaPolicy[]> {
    const rows = await this.fetch(wazuhId, '');
    if (!rows) return [];
    return this.keep(rows.items, toScaPolicy, wazuhId, 'policy');
  }

  async listChecks(
    wazuhId: string,
    policyId: string,
    query: IScaCheckQuery,
  ): Promise<IInventoryPage<IScaCheck>> {
    // The id goes into the URL path, so one that isn't a plausible Wazuh policy id never leaves.
    if (!SCA_POLICY_ID.test(policyId)) {
      this.checkId(wazuhId);
      throw policyNotFound();
    }
    const policies = await this._policies.listPolicies(wazuhId);
    if (!policies.some((p) => p.policyId === policyId)) throw policyNotFound();

    const limit = Math.min(Math.max(Math.trunc(query.limit) || 1, 1), INVENTORY_PAGE_MAX);
    const offset = Math.max(Math.trunc(query.offset) || 0, 0);
    // Sorted by id so paging doesn't skip or repeat checks. Free text goes in `search`, never
    // `q`, which is Wazuh's query language.
    const params: Record<string, string> = {
      limit: String(limit),
      offset: String(offset),
      sort: '+id',
    };
    if (query.search?.trim()) params.search = query.search.trim();
    if (query.result) params.result = WAZUH_RESULT[query.result];
    if (query.id !== undefined) {
      if (!Number.isSafeInteger(query.id) || query.id < 0) throw policyNotFound();
      params.q = `id=${query.id}`;
    }

    const rows = await this.fetch(wazuhId, `/checks/${encodeURIComponent(policyId)}`, params);
    if (!rows) return { items: [], total: 0 };
    return {
      items: this.keep(rows.items, toScaCheck, wazuhId, 'check'),
      total: rows.total,
    };
  }

  private checkId(wazuhId: string): void {
    if (!WAZUH_AGENT_ID.test(wazuhId) || wazuhId === MANAGER_AGENT_ID) throw agentNotFound();
  }

  // Rows Wazuh sent in a shape we don't know are dropped, and logged so it shows up.
  private keep<T>(rows: Raw[], parse: (raw: Raw) => T | null, wazuhId: string, kind: string): T[] {
    const parsed = rows.map(parse);
    const kept = parsed.filter((row): row is T => row !== null);
    if (kept.length < rows.length) {
      this._logger?.warn(`Wazuh SCA: dropped ${rows.length - kept.length} unreadable ${kind}(s)`, {
        wazuhId,
        received: rows.length,
      });
    }
    return kept;
  }

  // Null when the agent has never connected (no database yet).
  private async fetch(
    wazuhId: string,
    suffix: string,
    query: Record<string, string> = {},
  ): Promise<{ items: Raw[]; total: number } | null> {
    this.checkId(wazuhId);
    const res = await this._api.request<IWazuhList>('GET', `/sca/${wazuhId}${suffix}`, { query });
    const body = res.body;
    const codes = (body.data?.failed_items ?? []).map((f) => f.error?.code);
    if (codes.includes(WAZUH_AGENT_NOT_FOUND)) throw agentNotFound();
    if (
      codes.includes(WAZUH_NO_AGENT_DB) ||
      (res.status === 400 && body.error === WAZUH_NO_AGENT_DB)
    ) {
      return null;
    }
    const items = body.data?.affected_items;
    const total = body.data?.total_affected_items;
    // Any other failed_items entry means Wazuh refused the agent: not something to show as "none".
    if (
      res.status !== 200 ||
      codes.length > 0 ||
      !Array.isArray(items) ||
      typeof total !== 'number'
    ) {
      throw this._api.unavailable('Reading SCA data failed', {
        status: res.status,
        error: body.error ?? null,
        failedCodes: codes,
        wazuhId,
      });
    }
    return { items: items.filter(isRaw), total };
  }
}
