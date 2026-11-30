import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  osFamilyOf,
  toHardware,
  toHotfix,
  toNetwork,
  toOs,
  toPackage,
  toPort,
  toProcess,
} from '../../src/infrastructure/integrations/wazuh/wazuh-syscollector.parsers.ts';
import type { OsFamily } from '../../src/domain/types/agent-inventory.types.ts';

type Raw = Record<string, unknown>;

// Real replies from Wazuh 4.14.10, redacted; see tests/fixtures/wazuh-syscollector/README.md.
//   linux-deb  Ubuntu 24.04 container      linux-rpm   Rocky 9 container
//   windows    Windows 11 25H2 laptop      linux-host  Ubuntu 24.04 laptop
const FIXTURES = new URL('../fixtures/wazuh-syscollector/', import.meta.url);
const reply = (name: string) =>
  JSON.parse(readFileSync(new URL(`${name}.json`, FIXTURES), 'utf8')) as {
    data: { affected_items: Raw[]; total_affected_items: number };
  };
const rows = (name: string): Raw[] => reply(name).data.affected_items;
const first = (name: string): Raw => {
  const [row] = rows(name);
  if (!row) throw new Error(`${name} has no rows`);
  return row;
};

type Agent = 'linux-deb' | 'linux-rpm' | 'windows' | 'linux-host';
const FAMILY: Record<Agent, OsFamily> = {
  'linux-deb': 'linux',
  'linux-rpm': 'linux',
  windows: 'windows',
  'linux-host': 'linux',
};
const ALL: Agent[] = ['linux-deb', 'linux-rpm', 'windows', 'linux-host'];
// The Phase 1 container captures have no ports for rpm and no netproto for either.
const WITH_PORTS: Agent[] = ['linux-deb', 'windows', 'linux-host'];
const WITH_NETPROTO: Agent[] = ['windows', 'linux-host'];
const HOTFIX_FIXTURES = ['linux-hotfixes-empty', 'windows-hotfixes', 'linux-host-hotfixes-empty'];

// Every parsed value is either real or null: no Wazuh " " and no missing keys get through.
const expectClean = (value: unknown, path = '$'): void => {
  expect(value, path).not.toBeUndefined();
  if (typeof value === 'string') expect(value.trim(), `${path} is blank`).not.toBe('');
  if (Array.isArray(value)) value.forEach((v, i) => expectClean(v, `${path}[${i}]`));
  else if (value && typeof value === 'object' && !(value instanceof Date)) {
    for (const [k, v] of Object.entries(value)) expectClean(v, `${path}.${k}`);
  }
  if (value instanceof Date) expect(Number.isNaN(value.getTime()), path).toBe(false);
};

const parseAll = <T>(name: string, parse: (raw: Raw) => T | null): T[] => {
  const parsed = rows(name).map(parse);
  // Every row in the fixtures is a real one: none may be dropped.
  expect(parsed.filter((p) => p === null)).toHaveLength(0);
  return parsed as T[];
};

describe('toHardware', () => {
  it.each(ALL)('parses %s', (agent) => {
    const hw = toHardware(first(`${agent}-hardware`));
    expectClean(hw);
    expect(hw.cpuName).toMatch(/Intel/);
    expect(hw.cpuCores).toBeGreaterThan(0);
    expect(hw.ramTotalBytes).toBe(((first(`${agent}-hardware`).ram as Raw).total as number) * 1024);
    expect(hw.scannedAt).toBeInstanceOf(Date);
  });

  it("turns the containers' blank board serial into null and keeps a real one", () => {
    expect(toHardware(first('linux-deb-hardware')).boardSerial).toBeNull();
    expect(toHardware(first('linux-rpm-hardware')).boardSerial).toBeNull();
    expect(toHardware(first('windows-hardware')).boardSerial).toBe('REDACTED0000');
  });

  it('reads RAM in KiB and usage as a percentage', () => {
    expect(toHardware(first('windows-hardware'))).toMatchObject({
      cpuName: 'Intel(R) Core(TM) 5 120U',
      cpuCores: 12,
      cpuMhz: 2496,
      ramTotalBytes: 16453060 * 1024,
      ramFreeBytes: 3684996 * 1024,
      ramUsagePercent: 77,
    });
  });
});

describe('toOs', () => {
  it.each(ALL)('parses %s', (agent) => {
    const os = toOs(first(`${agent}-os`));
    expectClean(os);
    expect(os.family).toBe(FAMILY[agent]);
    expect(os.name).not.toBeNull();
    expect(os.hostname).not.toBeNull();
    expect(os.architecture).toBe('x86_64');
  });

  it('reads Windows build and display version, which have no Linux equivalent', () => {
    expect(toOs(first('windows-os'))).toMatchObject({
      family: 'windows',
      name: 'Microsoft Windows 11 Home Single Language',
      version: '10.0.26200.9974',
      major: '10',
      minor: '0',
      build: '26200.9974',
      displayVersion: '25H2',
      platform: null,
      kernelName: null,
      kernelRelease: null,
      kernelVersion: null,
      codename: null,
    });
  });

  it('leaves out the legacy Windows os_release ("2009")', () => {
    const raw = first('windows-os');
    expect(raw.os_release).toBe('2009');
    expect(Object.values(toOs(raw))).not.toContain('2009');
  });

  it('reads the kernel on Linux', () => {
    expect(toOs(first('linux-host-os'))).toMatchObject({
      name: 'Ubuntu',
      version: '24.04.3 LTS (Noble Numbat)',
      codename: 'noble',
      platform: 'ubuntu',
      kernelName: 'Linux',
      kernelRelease: '6.17.0-35-generic',
      build: null,
      displayVersion: null,
    });
    expect(toOs(first('linux-rpm-os'))).toMatchObject({ name: 'Rocky Linux', codename: null });
  });
});

describe('osFamilyOf', () => {
  it.each([
    [{ name: 'macOS', platform: 'darwin', kernelName: 'Darwin' }, 'macos'],
    [{ name: 'Microsoft Windows Server 2022', platform: null, kernelName: null }, 'windows'],
    [{ name: 'Alpine Linux', platform: 'alpine', kernelName: 'Linux' }, 'linux'],
    [{ name: null, platform: null, kernelName: null }, 'unknown'],
  ] as const)('%o is %s', (os, family) => {
    expect(osFamilyOf(os)).toBe(family);
  });
});

describe('toNetwork', () => {
  const network = (agent: Agent) =>
    toNetwork(
      rows(`${agent}-netiface`),
      rows(`${agent}-netaddr`),
      WITH_NETPROTO.includes(agent) ? rows(`${agent}-netproto`) : [],
    );

  it.each(ALL)('joins every %s row onto its interface', (agent) => {
    const net = network(agent);
    expectClean(net);
    expect(net.interfaces).toHaveLength(rows(`${agent}-netiface`).length);
    expect(net.interfaces.flatMap((i) => i.addresses)).toHaveLength(
      rows(`${agent}-netaddr`).length,
    );
    if (WITH_NETPROTO.includes(agent)) {
      expect(net.interfaces.flatMap((i) => i.protocols)).toHaveLength(
        rows(`${agent}-netproto`).length,
      );
    }
    for (const iface of net.interfaces) expect(iface.scannedAt).toBeInstanceOf(Date);
  });

  it("nulls the Windows loopback's sentinel MTU, zero MAC and blank type", () => {
    const net = network('windows');
    const loopback = net.interfaces.find((i) => i.name === 'Loopback Pseudo-Interface 1');
    expect(loopback).toMatchObject({
      adapter: 'Software Loopback Interface 1',
      type: null,
      mac: null,
      mtu: null,
      state: 'up',
    });
    expect(loopback?.addresses).toContainEqual({
      protocol: 'ipv6',
      address: '::1',
      netmask: null,
      broadcast: null,
    });
    // Only Windows names the adapter behind each interface.
    expect(net.interfaces.every((i) => i.adapter !== null)).toBe(true);
    expect(network('linux-host').interfaces.every((i) => i.adapter === null)).toBe(true);
  });

  it('reads gateways and DHCP from netproto', () => {
    const net = network('linux-host');
    const protocols = net.interfaces.flatMap((i) => i.protocols);
    // Linux never knows DHCP, and repeats the IPv4 gateway on the IPv6 row.
    expect(protocols).toContainEqual({ protocol: 'ipv4', gateway: '10.20.24.1', dhcp: 'unknown' });
    expect(protocols).toContainEqual({ protocol: 'ipv6', gateway: '10.20.24.1', dhcp: 'unknown' });
    expect(protocols.every((p) => p.dhcp === 'unknown')).toBe(true);
    // IPv6 addresses carry no broadcast.
    const v6 = net.interfaces.flatMap((i) => i.addresses).filter((a) => a.protocol === 'ipv6');
    expect(v6.length).toBeGreaterThan(0);
    expect(v6.every((a) => a.broadcast === null)).toBe(true);
  });

  it("keeps an address whose interface netiface didn't list", () => {
    const net = toNetwork([], [{ iface: 'tun0', address: '10.8.0.2', proto: 'ipv4' }], []);
    expect(net.interfaces).toEqual([
      expect.objectContaining({ name: 'tun0', mtu: null, addresses: [expect.anything()] }),
    ]);
  });
});

describe('toPackage', () => {
  it.each(ALL)('parses every %s package', (agent) => {
    const packages = parseAll(`${agent}-packages`, toPackage);
    expectClean(packages);
    for (const p of packages) {
      expect(p.format).not.toBeNull();
      expect(p.scannedAt).toBeInstanceOf(Date);
      if (p.installedAt !== null) expect(Number.isNaN(Date.parse(p.installedAt))).toBe(false);
    }
  });

  it('reads deb size in bytes and has no install time for deb', () => {
    const [apt] = parseAll('linux-deb-packages', toPackage);
    expect(apt).toMatchObject({
      name: 'libapt-pkg6.0t64',
      format: 'deb',
      sizeBytes: 3328000,
      installedAt: null,
      location: null,
      priority: 'optional',
    });
  });

  it("turns rpm's zoneless install time into ISO 8601 without an offset", () => {
    const [readline] = parseAll('linux-rpm-packages', toPackage);
    expect(readline).toMatchObject({
      name: 'readline',
      installedAt: '2026-11-13T00:29:43',
      priority: null,
      source: null,
    });
  });

  it("nulls Windows' always-zero size and its blank deb-only fields", () => {
    const packages = parseAll('windows-packages', toPackage);
    // Windows reports globally installed npm packages next to its own.
    expect(new Set(packages.map((p) => p.format))).toEqual(new Set(['win', 'npm']));
    expect(packages.every((p) => p.sizeBytes === null)).toBe(true);
    expect(packages.every((p) => p.section === null && p.priority === null)).toBe(true);
    expect(packages.find((p) => p.name === 'Windows Web Experience Pack')?.vendor).toBeNull();
    expect(packages.some((p) => p.installedAt?.endsWith('+00:00'))).toBe(true);
  });

  it('reads snap and pypi packages next to deb on a desktop host', () => {
    const packages = parseAll('linux-host-packages', toPackage);
    expect(new Set(packages.map((p) => p.format))).toEqual(new Set(['deb', 'snap', 'pypi']));
  });

  it('drops a row without a name and nulls an unknown install time', () => {
    expect(toPackage({ version: '1.0' })).toBeNull();
    expect(toPackage({ name: 'x', install_time: 'yesterday' })?.installedAt).toBeNull();
  });
});

describe('toPort', () => {
  it.each(WITH_PORTS)('parses every %s port', (agent) => {
    const ports = parseAll(`${agent}-ports`, toPort);
    expectClean(ports);
    for (const p of ports) {
      expect(p.protocol).toMatch(/^(tcp|udp)6?$/);
      expect(p.localPort).toEqual(expect.any(Number));
      // Only TCP has a state.
      if (p.protocol?.startsWith('udp')) expect(p.state).toBeNull();
      else expect(p.state).not.toBeNull();
    }
  });

  it("nulls the unknown owner of a container's sockets", () => {
    const [port] = parseAll('linux-deb-ports', toPort);
    expect(port).toMatchObject({ pid: null, process: null, state: 'listening' });
  });

  it('has no remote IP for Windows UDP, while Linux reports 0.0.0.0', () => {
    const udp = (agent: Agent) =>
      parseAll(`${agent}-ports`, toPort).filter((p) => p.protocol?.startsWith('udp'));
    expect(udp('windows').length).toBeGreaterThan(0);
    expect(udp('windows').every((p) => p.remoteIp === null)).toBe(true);
    expect(udp('linux-host').every((p) => p.remoteIp !== null)).toBe(true);
  });
});

describe('toProcess', () => {
  it.each(ALL)('parses every %s process', (agent) => {
    const processes = parseAll(`${agent}-processes`, (raw) => toProcess(raw, FAMILY[agent]));
    expectClean(processes);
    for (const p of processes) {
      expect(p.pid).toEqual(expect.any(Number));
      expect(p.name).not.toBeNull();
      expect(p.startedAt).toBeInstanceOf(Date);
    }
  });

  it('reads user, group and state on Linux', () => {
    for (const agent of ['linux-deb', 'linux-rpm', 'linux-host'] as const) {
      for (const p of parseAll(`${agent}-processes`, (raw) => toProcess(raw, 'linux'))) {
        expect(p.user).not.toBeNull();
        expect(p.group).not.toBeNull();
        expect(p.state).toMatch(/^[A-Z]$/);
      }
    }
  });

  it('has no user, group, state or nice on Windows', () => {
    for (const p of parseAll('windows-processes', (raw) => toProcess(raw, 'windows'))) {
      expect(p).toMatchObject({ user: null, group: null, state: null, nice: null });
    }
  });

  it('converts Linux KiB and pages to bytes, and keeps Windows bytes', () => {
    const init = rows('linux-host-processes').find((r) => r.name === 'init');
    if (!init) throw new Error('fixture has no init');
    expect(toProcess(init, 'linux')).toMatchObject({
      pid: 1,
      command: '/sbin/init',
      user: 'root',
      vmSizeBytes: (init.vm_size as number) * 1024,
      residentBytes: (init.resident as number) * 4096,
    });

    const svchost = rows('windows-processes').find((r) => r.name === 'svchost.exe');
    if (!svchost) throw new Error('fixture has no svchost');
    expect(toProcess(svchost, 'windows')).toMatchObject({
      vmSizeBytes: svchost.vm_size,
      residentBytes: null,
    });
  });

  it('works out a non-4 KiB page size from size and vm_size', () => {
    const p = toProcess({ pid: '9', vm_size: 1024, size: 64, resident: 10 }, 'linux');
    expect(p?.residentBytes).toBe(10 * 16384);
  });

  it('reports no memory where the unit is unknown', () => {
    const raw = first('linux-deb-processes');
    expect(toProcess(raw, 'macos')).toMatchObject({ vmSizeBytes: null, residentBytes: null });
  });

  it('drops a row without a numeric pid', () => {
    expect(toProcess({ name: 'x', pid: ' ' }, 'linux')).toBeNull();
  });
});

describe('toHotfix', () => {
  it.each(HOTFIX_FIXTURES)('parses every row of %s', (name) => {
    const hotfixes = parseAll(name, toHotfix);
    expectClean(hotfixes);
    expect(hotfixes).toHaveLength(reply(name).data.total_affected_items);
  });

  it('reads the KB number and the flat scan_time Windows sends', () => {
    const hotfixes = parseAll('windows-hotfixes', toHotfix);
    expect(hotfixes).toHaveLength(21);
    expect(hotfixes.every((h) => /^KB\d+$/.test(h.id))).toBe(true);
    expect(hotfixes[0]).toEqual({ id: 'KB2267602', scannedAt: new Date('2026-11-30T05:06:48Z') });
  });

  it('has none on Linux', () => {
    expect(rows('linux-hotfixes-empty')).toEqual([]);
    expect(rows('linux-host-hotfixes-empty')).toEqual([]);
  });
});
