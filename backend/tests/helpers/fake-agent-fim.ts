import type {
  IAgentFim,
  IFimFileQuery,
} from '../../src/application/interfaces/services/agent-fim.interface.ts';
import type {
  IFimFile,
  IFimScan,
  IFimWatchedPath,
} from '../../src/domain/types/agent-fim.types.ts';
import type { IInventoryPage } from '../../src/domain/types/agent-inventory.types.ts';
import { AppError } from '../../src/domain/errors/AppError.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../src/domain/enums/ErrorMessage.ts';

export const makeFimFile = (path: string, overrides: Partial<IFimFile> = {}): IFimFile => ({
  path,
  type: 'file',
  size: 170,
  permissions: 'rw-r--r--',
  uid: '0',
  user: 'root',
  gid: '0',
  group: 'root',
  md5: 'e5954f9bd28c7a852203c07a1d7f7641',
  sha1: 'efe8a01364ab161461f9539cdafb5d36a2df1845',
  sha256: '39a9743405c3f51e81c9b00c18729f3355d7252d36b3901d631fff62c3cc10b6',
  mtime: '2026-12-08T10:00:23+00:00',
  recordedAt: '2026-12-08T10:00:26+00:00',
  changes: 1,
  attributes: null,
  ...overrides,
});

// Stands in for Wazuh's FIM: files per agent, which agents are connected, and who is "unknown".
export class FakeAgentFim implements IAgentFim {
  files = new Map<string, IFimFile[]>();
  scans = new Map<string, IFimScan>();
  watched = new Map<string, IFimWatchedPath[]>();
  // Agents that exist in Wazuh but aren't connected.
  inactive = new Set<string>();
  // Registered but never connected: no FIM data at all.
  neverConnected = new Set<string>();
  down = false;
  started: string[] = [];
  lastQuery: IFimFileQuery | null = null;

  reset(): void {
    this.files.clear();
    this.scans.clear();
    this.watched.clear();
    this.inactive.clear();
    this.neverConnected.clear();
    this.down = false;
    this.started = [];
    this.lastQuery = null;
  }

  private check(wazuhId: string): void {
    if (this.down) {
      throw new AppError(
        AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
        ErrorMessage.AGENT_MANAGER_UNAVAILABLE,
      );
    }
    const known =
      this.files.has(wazuhId) || this.inactive.has(wazuhId) || this.neverConnected.has(wazuhId);
    if (!known) throw new AppError(AppErrorCode.AGENT_NOT_FOUND, ErrorMessage.AGENT_NOT_FOUND);
  }

  async listFiles(wazuhId: string, query: IFimFileQuery): Promise<IInventoryPage<IFimFile>> {
    this.check(wazuhId);
    this.lastQuery = query;
    const all = (this.files.get(wazuhId) ?? []).filter(
      (f) =>
        (!query.search || f.path.includes(query.search)) && (!query.file || f.path === query.file),
    );
    return { items: all.slice(query.offset, query.offset + query.limit), total: all.length };
  }

  async getLastScan(wazuhId: string): Promise<IFimScan | null> {
    this.check(wazuhId);
    return this.scans.get(wazuhId) ?? null;
  }

  async startScan(wazuhId: string): Promise<void> {
    this.check(wazuhId);
    if (this.inactive.has(wazuhId) || this.neverConnected.has(wazuhId)) {
      throw new AppError(AppErrorCode.AGENT_NOT_ACTIVE, ErrorMessage.AGENT_NOT_ACTIVE);
    }
    this.started.push(wazuhId);
  }

  async getWatchedPaths(wazuhId: string): Promise<IFimWatchedPath[] | null> {
    this.check(wazuhId);
    if (this.inactive.has(wazuhId) || this.neverConnected.has(wazuhId)) return null;
    return this.watched.get(wazuhId) ?? [];
  }
}
