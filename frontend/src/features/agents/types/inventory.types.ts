// An agent's inventory as GET /api/agents/:id/inventory/:section returns it (dates are ISO
// strings). A value the agent didn't report is null.

export type OsFamily = 'windows' | 'linux' | 'macos' | 'unknown';

export type InventorySection =
  'hardware' | 'os' | 'network' | 'packages' | 'ports' | 'processes' | 'hotfixes';

export type ListSection = Extract<
  InventorySection,
  'packages' | 'ports' | 'processes' | 'hotfixes'
>;

export interface IAgentHardware {
  cpuName: string | null;
  cpuCores: number | null;
  cpuMhz: number | null;
  ramTotalBytes: number | null;
  ramFreeBytes: number | null;
  ramUsagePercent: number | null;
  boardSerial: string | null;
  scannedAt: string | null;
}

export interface IAgentOs {
  family: OsFamily;
  name: string | null;
  version: string | null;
  major: string | null;
  minor: string | null;
  codename: string | null;
  platform: string | null;
  // Windows only.
  build: string | null;
  displayVersion: string | null;
  // Linux and macOS only.
  kernelName: string | null;
  kernelRelease: string | null;
  kernelVersion: string | null;
  architecture: string | null;
  hostname: string | null;
  scannedAt: string | null;
}

export interface INetworkTraffic {
  bytes: number | null;
  packets: number | null;
  errors: number | null;
  dropped: number | null;
}

export interface INetworkInterface {
  name: string;
  adapter: string | null;
  type: string | null;
  state: string | null;
  mac: string | null;
  mtu: number | null;
  rx: INetworkTraffic;
  tx: INetworkTraffic;
  addresses: {
    protocol: string | null;
    address: string;
    netmask: string | null;
    broadcast: string | null;
  }[];
  protocols: { protocol: string | null; gateway: string | null; dhcp: string | null }[];
  scannedAt: string | null;
}

export interface IAgentNetwork {
  interfaces: INetworkInterface[];
  truncated: boolean;
}

export interface IInstalledPackage {
  name: string;
  version: string | null;
  architecture: string | null;
  format: string | null;
  vendor: string | null;
  description: string | null;
  source: string | null;
  section: string | null;
  priority: string | null;
  sizeBytes: number | null;
  location: string | null;
  installedAt: string | null;
  scannedAt: string | null;
}

export interface IOpenPort {
  protocol: string | null;
  localIp: string | null;
  localPort: number | null;
  remoteIp: string | null;
  remotePort: number | null;
  state: string | null;
  pid: number | null;
  process: string | null;
  scannedAt: string | null;
}

export interface IAgentProcess {
  pid: number;
  ppid: number | null;
  name: string | null;
  command: string | null;
  args: string | null;
  user: string | null;
  group: string | null;
  state: string | null;
  priority: number | null;
  nice: number | null;
  threads: number | null;
  vmSizeBytes: number | null;
  residentBytes: number | null;
  startedAt: string | null;
  scannedAt: string | null;
}

export interface IHotfix {
  id: string;
  scannedAt: string | null;
}

export interface IInventoryList<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface IListRows {
  packages: IInstalledPackage;
  ports: IOpenPort;
  processes: IAgentProcess;
  hotfixes: IHotfix;
}

export interface IInventoryListQuery {
  limit: number;
  offset: number;
  search?: string;
}
