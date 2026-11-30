// Turns Wazuh syscollector items into domain types. Pure, and defensive about shape: the fields an
// agent sends depend on its OS (see tests/fixtures/wazuh-syscollector/README.md), so every field
// is optional and anything unexpected becomes null rather than an error.
import type {
  IAgentHardware,
  IAgentNetwork,
  IAgentOs,
  IAgentProcess,
  IHotfix,
  IInstalledPackage,
  INetworkInterface,
  INetworkTraffic,
  IOpenPort,
  OsFamily,
} from '../../../domain/types/agent-inventory.types.ts';

type Raw = Record<string, unknown>;

const KIB = 1024;
// Windows reports MTU -1 (as unsigned 32-bit) for its loopback pseudo-interface.
const MTU_UNKNOWN = 4294967295;
const NO_MAC = '00:00:00:00:00:00';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// rpm's install time: "Fri Nov 13 00:29:43 2026", the agent's local time with no zone.
const CTIME = /^[A-Z][a-z]{2} ([A-Z][a-z]{2}) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

const obj = (value: unknown): Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};

// Wazuh sends " " for a value it couldn't read.
const str = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const int = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  return null;
};

const positive = (value: unknown): number | null => {
  const n = num(value);
  return n !== null && n > 0 ? n : null;
};

const times = (value: number | null, factor: number): number | null =>
  value === null ? null : value * factor;

const isoDate = (value: unknown): Date | null => {
  const s = str(value);
  if (s === null || !ISO_DATE.test(s)) return null;
  const date = new Date(s);
  return Number.isNaN(date.getTime()) ? null : date;
};

const epochSeconds = (value: unknown): Date | null => {
  const n = positive(value);
  return n === null ? null : new Date(n * 1000);
};

// Inventory rows carry scan.time; hotfixes carry a flat scan_time; netaddr and netproto neither.
const scannedAt = (raw: Raw): Date | null => isoDate(obj(raw.scan).time ?? raw.scan_time);

const installedAt = (value: unknown): string | null => {
  const s = str(value);
  if (s === null) return null;
  if (ISO_DATE.test(s)) return Number.isNaN(new Date(s).getTime()) ? null : s;
  const m = CTIME.exec(s);
  if (!m) return null;
  const [, mon, day, hh, mm, ss, year] = m;
  const month = MONTHS.indexOf(mon ?? '') + 1;
  if (month === 0) return null;
  const pad = (v: string | number | undefined) => String(v).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}T${hh}:${mm}:${ss}`;
};

export const toHardware = (raw: Raw): IAgentHardware => {
  const cpu = obj(raw.cpu);
  const ram = obj(raw.ram);
  return {
    cpuName: str(cpu.name),
    cpuCores: positive(cpu.cores),
    cpuMhz: positive(cpu.mhz),
    // Wazuh reports RAM in KiB.
    ramTotalBytes: times(positive(ram.total), KIB),
    ramFreeBytes: times(num(ram.free), KIB),
    ramUsagePercent: num(ram.usage),
    boardSerial: str(raw.board_serial),
    scannedAt: scannedAt(raw),
  };
};

export const osFamilyOf = (os: Pick<IAgentOs, 'name' | 'platform' | 'kernelName'>): OsFamily => {
  const kernel = os.kernelName?.toLowerCase();
  const platform = os.platform?.toLowerCase();
  // Windows reports neither sysname nor platform; its name says so.
  if (platform === 'windows' || /\bwindows\b/i.test(os.name ?? '')) return 'windows';
  if (kernel === 'darwin' || platform === 'darwin') return 'macos';
  if (kernel === 'linux') return 'linux';
  return 'unknown';
};

export const toOs = (raw: Raw): IAgentOs => {
  const os = obj(raw.os);
  const fields = {
    name: str(os.name),
    version: str(os.version),
    major: str(os.major),
    minor: str(os.minor),
    codename: str(os.codename),
    platform: str(os.platform),
    build: str(os.build),
    displayVersion: str(os.display_version),
    kernelName: str(raw.sysname),
    kernelRelease: str(raw.release),
    kernelVersion: str(raw.version),
    architecture: str(raw.architecture),
    hostname: str(raw.hostname),
    scannedAt: scannedAt(raw),
  };
  return { family: osFamilyOf(fields), ...fields };
};

const traffic = (value: unknown): INetworkTraffic => {
  const t = obj(value);
  return {
    bytes: num(t.bytes),
    packets: num(t.packets),
    errors: num(t.errors),
    dropped: num(t.dropped),
  };
};

const emptyInterface = (name: string): INetworkInterface => ({
  name,
  adapter: null,
  type: null,
  state: null,
  mac: null,
  mtu: null,
  rx: traffic(null),
  tx: traffic(null),
  addresses: [],
  protocols: [],
  scannedAt: null,
});

// Wazuh splits the network into three lists (netiface, netaddr, netproto) linked by the
// interface's name; this joins them back into one entry per interface.
export const toNetwork = (
  ifaces: Raw[],
  addrs: Raw[],
  protos: Raw[],
  truncated = false,
): IAgentNetwork => {
  const byName = new Map<string, INetworkInterface>();
  const entry = (name: string): INetworkInterface => {
    let iface = byName.get(name);
    if (!iface) {
      iface = emptyInterface(name);
      byName.set(name, iface);
    }
    return iface;
  };

  for (const raw of ifaces) {
    const name = str(raw.name);
    if (name === null) continue;
    const mac = str(raw.mac)?.toLowerCase() ?? null;
    const mtu = positive(raw.mtu);
    Object.assign(entry(name), {
      adapter: str(raw.adapter),
      type: str(raw.type),
      state: str(raw.state),
      mac: mac === NO_MAC ? null : mac,
      mtu: mtu === MTU_UNKNOWN ? null : mtu,
      rx: traffic(raw.rx),
      tx: traffic(raw.tx),
      scannedAt: scannedAt(raw),
    });
  }
  for (const raw of addrs) {
    const name = str(raw.iface);
    const address = str(raw.address);
    if (name === null || address === null) continue;
    entry(name).addresses.push({
      protocol: str(raw.proto),
      address,
      netmask: str(raw.netmask),
      broadcast: str(raw.broadcast),
    });
  }
  for (const raw of protos) {
    const name = str(raw.iface);
    if (name === null) continue;
    entry(name).protocols.push({
      protocol: str(raw.type),
      gateway: str(raw.gateway),
      dhcp: str(raw.dhcp),
    });
  }
  return { interfaces: [...byName.values()], truncated };
};

export const toPackage = (raw: Raw): IInstalledPackage | null => {
  const name = str(raw.name);
  if (name === null) return null;
  return {
    name,
    version: str(raw.version),
    architecture: str(raw.architecture),
    format: str(raw.format),
    vendor: str(raw.vendor),
    description: str(raw.description),
    source: str(raw.source),
    section: str(raw.section),
    priority: str(raw.priority),
    sizeBytes: positive(raw.size),
    location: str(raw.location),
    installedAt: installedAt(raw.install_time),
    scannedAt: scannedAt(raw),
  };
};

export const toPort = (raw: Raw): IOpenPort => {
  const local = obj(raw.local);
  const remote = obj(raw.remote);
  return {
    protocol: str(raw.protocol),
    localIp: str(local.ip),
    localPort: int(local.port),
    remoteIp: str(remote.ip),
    remotePort: int(remote.port),
    state: str(raw.state),
    // 0 means Wazuh couldn't tell which process owns the socket.
    pid: positive(int(raw.pid)),
    process: str(raw.process),
    scannedAt: scannedAt(raw),
  };
};

// Linux reports vm_size in KiB but resident in pages, and size (the same quantity as vm_size)
// in pages too, so the page size is vm_size * 1024 / size: no guessing 4 KiB on 16 KiB kernels.
const linuxResidentBytes = (raw: Raw): number | null => {
  const resident = num(raw.resident);
  if (resident === 0) return 0;
  const vmKib = positive(raw.vm_size);
  const pages = positive(raw.size);
  if (resident === null || vmKib === null || pages === null) return null;
  const pageSize = 2 ** Math.round(Math.log2((vmKib * KIB) / pages));
  return resident * pageSize;
};

export const toProcess = (raw: Raw, family: OsFamily): IAgentProcess | null => {
  const pid = int(raw.pid);
  if (pid === null) return null;
  const vmSize = num(raw.vm_size);
  return {
    pid,
    ppid: int(raw.ppid),
    name: str(raw.name),
    command: str(raw.cmd),
    args: str(raw.argvs),
    user: str(raw.euser),
    group: str(raw.egroup),
    state: str(raw.state),
    priority: num(raw.priority),
    // Windows has no nice; the few Windows rows that carry one always say 0.
    nice: family === 'windows' ? null : num(raw.nice),
    threads: positive(raw.nlwp),
    // Windows already reports bytes; macOS units are unverified, so it gets none.
    vmSizeBytes: family === 'windows' ? vmSize : family === 'linux' ? times(vmSize, KIB) : null,
    residentBytes: family === 'linux' ? linuxResidentBytes(raw) : null,
    startedAt: epochSeconds(raw.start_time),
    scannedAt: scannedAt(raw),
  };
};

export const toHotfix = (raw: Raw): IHotfix | null => {
  const id = str(raw.hotfix);
  return id === null ? null : { id, scannedAt: scannedAt(raw) };
};
