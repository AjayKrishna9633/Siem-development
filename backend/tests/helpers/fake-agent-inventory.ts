import type {
  IAgentInventory,
  IInventoryQuery,
} from '../../src/application/interfaces/services/agent-inventory.interface.ts';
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
} from '../../src/domain/types/agent-inventory.types.ts';
import { AppError } from '../../src/domain/errors/AppError.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../src/domain/enums/ErrorMessage.ts';

export const SCANNED_AT = new Date('2026-11-30T07:03:10.000Z');

export const makeHardware = (overrides: Partial<IAgentHardware> = {}): IAgentHardware => ({
  cpuName: 'Intel(R) Core(TM) i5-1235U',
  cpuCores: 12,
  cpuMhz: 2496,
  ramTotalBytes: 16_000_000_000,
  ramFreeBytes: 6_000_000_000,
  ramUsagePercent: 62,
  boardSerial: null,
  scannedAt: SCANNED_AT,
  ...overrides,
});

export const makeOs = (overrides: Partial<IAgentOs> = {}): IAgentOs => ({
  family: 'linux',
  name: 'Ubuntu',
  version: '24.04.3 LTS (Noble Numbat)',
  major: '24',
  minor: '04',
  codename: 'noble',
  platform: 'ubuntu',
  build: null,
  displayVersion: null,
  kernelName: 'Linux',
  kernelRelease: '6.8.0-88-generic',
  kernelVersion: '#89-Ubuntu SMP',
  architecture: 'x86_64',
  hostname: 'lab-ubuntu-01',
  scannedAt: SCANNED_AT,
  ...overrides,
});

export const makePackage = (name: string): IInstalledPackage => ({
  name,
  version: '1.0.0',
  architecture: 'amd64',
  format: 'deb',
  vendor: null,
  description: null,
  source: null,
  section: null,
  priority: null,
  sizeBytes: null,
  location: null,
  installedAt: null,
  scannedAt: SCANNED_AT,
});

export const makeProcess = (pid: number, name: string): IAgentProcess => ({
  pid,
  ppid: 1,
  name,
  command: `/usr/bin/${name}`,
  args: null,
  user: 'root',
  group: 'root',
  state: 'S',
  priority: 20,
  nice: 0,
  threads: 1,
  vmSizeBytes: 4096,
  residentBytes: 1024,
  startedAt: new Date('2026-11-30T06:00:00.000Z'),
  scannedAt: SCANNED_AT,
});

interface IFakeAgentData {
  hardware: IAgentHardware;
  os: IAgentOs;
  network: IAgentNetwork;
  packages: IInstalledPackage[];
  ports: IOpenPort[];
  processes: IAgentProcess[];
  hotfixes: IHotfix[];
}

export const makeAgentData = (overrides: Partial<IFakeAgentData> = {}): IFakeAgentData => ({
  hardware: makeHardware(),
  os: makeOs(),
  network: { interfaces: [], truncated: false },
  packages: [],
  ports: [],
  processes: [],
  hotfixes: [],
  ...overrides,
});

export interface IInventoryCall {
  method: string;
  wazuhId: string;
  query?: IInventoryQuery;
  family?: OsFamily;
}

// Stands in for the Wazuh syscollector API. Behaves like the real adapter: unknown ids and 000
// throw AGENT_NOT_FOUND, registered agents that never connected have no inventory, and search is a
// plain substring match on the name.
export class FakeAgentInventory implements IAgentInventory {
  agents = new Map<string, IFakeAgentData>();
  neverConnected = new Set<string>();
  down = false;
  calls: IInventoryCall[] = [];

  reset(): void {
    this.agents.clear();
    this.neverConnected.clear();
    this.down = false;
    this.calls = [];
  }

  async getHardware(wazuhId: string): Promise<IAgentHardware | null> {
    return this.read('getHardware', wazuhId)?.hardware ?? null;
  }

  async getOs(wazuhId: string): Promise<IAgentOs | null> {
    return this.read('getOs', wazuhId)?.os ?? null;
  }

  async getNetwork(wazuhId: string): Promise<IAgentNetwork> {
    return this.read('getNetwork', wazuhId)?.network ?? { interfaces: [], truncated: false };
  }

  async listPackages(
    wazuhId: string,
    query: IInventoryQuery,
  ): Promise<IInventoryPage<IInstalledPackage>> {
    return page(this.read('listPackages', wazuhId, query)?.packages ?? [], query, (p) => p.name);
  }

  async listPorts(wazuhId: string, query: IInventoryQuery): Promise<IInventoryPage<IOpenPort>> {
    return page(this.read('listPorts', wazuhId, query)?.ports ?? [], query, (p) => p.process);
  }

  async listProcesses(
    wazuhId: string,
    query: IInventoryQuery,
    family: OsFamily,
  ): Promise<IInventoryPage<IAgentProcess>> {
    const data = this.read('listProcesses', wazuhId, query, family);
    return page(data?.processes ?? [], query, (p) => p.name);
  }

  async listHotfixes(wazuhId: string, query: IInventoryQuery): Promise<IInventoryPage<IHotfix>> {
    return page(this.read('listHotfixes', wazuhId, query)?.hotfixes ?? [], query, (h) => h.id);
  }

  private read(
    method: string,
    wazuhId: string,
    query?: IInventoryQuery,
    family?: OsFamily,
  ): IFakeAgentData | null {
    this.calls.push({
      method,
      wazuhId,
      ...(query && { query }),
      ...(family && { family }),
    });
    if (this.down) {
      throw new AppError(
        AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
        ErrorMessage.AGENT_MANAGER_UNAVAILABLE,
      );
    }
    if (this.neverConnected.has(wazuhId)) return null;
    const data = this.agents.get(wazuhId);
    if (!data) throw new AppError(AppErrorCode.AGENT_NOT_FOUND, ErrorMessage.AGENT_NOT_FOUND);
    return data;
  }
}

const page = <T>(
  rows: T[],
  query: IInventoryQuery,
  text: (row: T) => string | null,
): IInventoryPage<T> => {
  const search = query.search?.toLowerCase();
  const matching = search ? rows.filter((row) => text(row)?.toLowerCase().includes(search)) : rows;
  return {
    items: matching.slice(query.offset, query.offset + query.limit),
    total: matching.length,
  };
};
