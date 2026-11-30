// An agent's syscollector inventory, as Wazuh reports it, normalised so the same field means the
// same thing on every OS. A value the agent didn't report is null (Wazuh's " " included).

export type OsFamily = 'windows' | 'linux' | 'macos' | 'unknown';

export interface IAgentHardware {
  cpuName: string | null;
  cpuCores: number | null;
  cpuMhz: number | null;
  ramTotalBytes: number | null;
  ramFreeBytes: number | null;
  ramUsagePercent: number | null;
  boardSerial: string | null;
  scannedAt: Date | null;
}

export interface IAgentOs {
  family: OsFamily;
  // "Ubuntu", "Rocky Linux", "Microsoft Windows 11 Home Single Language".
  name: string | null;
  // "24.04.3 LTS (Noble Numbat)" on Linux, "10.0.26200.9974" on Windows.
  version: string | null;
  major: string | null;
  minor: string | null;
  codename: string | null;
  platform: string | null;
  // Windows only: "26200.9974" and "25H2". Wazuh's os_release ("2009") is left out on purpose:
  // it is a frozen legacy registry value, not the release.
  build: string | null;
  displayVersion: string | null;
  // Linux and macOS only: uname -s, -r and -v.
  kernelName: string | null;
  kernelRelease: string | null;
  kernelVersion: string | null;
  architecture: string | null;
  hostname: string | null;
  scannedAt: Date | null;
}

export interface INetworkTraffic {
  bytes: number | null;
  packets: number | null;
  errors: number | null;
  dropped: number | null;
}

export interface INetworkAddress {
  // "ipv4" or "ipv6".
  protocol: string | null;
  address: string;
  netmask: string | null;
  broadcast: string | null;
}

// One per interface and IP version (Wazuh's netproto).
export interface INetworkProtocol {
  protocol: string | null;
  gateway: string | null;
  // "enabled", "disabled" or "unknown".
  dhcp: string | null;
}

export interface INetworkInterface {
  name: string;
  // Windows only: the adapter's description, e.g. "Intel(R) Wi-Fi 6E AX211 160MHz".
  adapter: string | null;
  // "ethernet", "wireless", ...
  type: string | null;
  state: string | null;
  mac: string | null;
  mtu: number | null;
  rx: INetworkTraffic;
  tx: INetworkTraffic;
  addresses: INetworkAddress[];
  protocols: INetworkProtocol[];
  scannedAt: Date | null;
}

export interface IAgentNetwork {
  interfaces: INetworkInterface[];
  // True when the agent reported more rows than one call returns, so some are missing.
  truncated: boolean;
}

export interface IInstalledPackage {
  name: string;
  version: string | null;
  architecture: string | null;
  // "deb", "rpm", "win", "snap", "pypi", "npm", ...
  format: string | null;
  vendor: string | null;
  description: string | null;
  source: string | null;
  section: string | null;
  priority: string | null;
  // Null when unknown: Windows always reports 0.
  sizeBytes: number | null;
  location: string | null;
  // ISO 8601. Without an offset (the agent's local time) when Wazuh gave none, as rpm does.
  installedAt: string | null;
  scannedAt: Date | null;
}

export interface IOpenPort {
  // "tcp", "udp", "tcp6", "udp6".
  protocol: string | null;
  localIp: string | null;
  localPort: number | null;
  remoteIp: string | null;
  remotePort: number | null;
  // TCP only ("listening", "established", ...); null for UDP.
  state: string | null;
  pid: number | null;
  process: string | null;
  scannedAt: Date | null;
}

export interface IAgentProcess {
  pid: number;
  ppid: number | null;
  name: string | null;
  command: string | null;
  args: string | null;
  // Linux and macOS only: the effective user and group, and the state letter (R, S, Z, ...).
  user: string | null;
  group: string | null;
  state: string | null;
  // As the OS reports it: kernel priority on Linux (nice + 20), base priority on Windows.
  priority: number | null;
  nice: number | null;
  threads: number | null;
  // Converted to bytes from each OS's own unit; null where the unit is unknown.
  vmSizeBytes: number | null;
  residentBytes: number | null;
  startedAt: Date | null;
  scannedAt: Date | null;
}

export interface IHotfix {
  // "KB5066128".
  id: string;
  scannedAt: Date | null;
}

export interface IInventoryPage<T> {
  items: T[];
  total: number;
}
