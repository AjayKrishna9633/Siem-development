# Wazuh syscollector fixtures

Real replies from a Wazuh 4.14.10 manager for four agents.

| Prefix       | Agent                                   | Captured from        |
| ------------ | --------------------------------------- | -------------------- |
| `linux-deb`  | Ubuntu 24.04 container (WSL2 kernel)    | lab containers       |
| `linux-rpm`  | Rocky Linux 9.9 container (WSL2 kernel) | lab containers       |
| `windows`    | Windows 11 Home 25H2, laptop            | real host, agent 001 |
| `linux-host` | Ubuntu 24.04.3, bare-metal laptop       | real host, agent 002 |

Package searches for the Files tab's diff notice (2026-12-11, `GET
/syscollector/{id}/packages?name=…&select=name,version,format`, so other fields are missing):
`linux-deb-packages-diffutils` and `linux-rpm-packages-diffutils` find `diffutils`;
`packages-not-found` is the empty answer for a name nobody has.

Error replies: `never-connected` (HTTP 400, error 2007), `agent-not-found` (HTTP 200,
`failed_items` code 1701), `bad-agent-id` and `limit-too-large` (HTTP 400, no error number).

## How they were made

Lists were fetched with `limit=500` and then trimmed to one row of each shape (the set of fields
present, and which of them were `" "`), keeping the shortest row of each. `total_affected_items`
is the real total, so it no longer equals the number of rows. The network lists and hotfixes are
small and kept whole.

Redacted: hostnames (`WIN-LAB-01`, `lab-ubuntu-01`), the user name in process users and in
`/home/…` and `C:\Users\…` paths (`labuser`), board serials (`REDACTED0000`), MACs
(`02:00:00:00:00:NN`), link-local IPv6 (`fe80::N`, since they embed the MAC), LAN addresses
(`192.168.x.y` → `10.20.x.y`, keeping subnets and broadcasts consistent) and public peers
(`203.0.113.N`). Loopback, link-local IPv4, multicast and the default Docker/WSL bridges
(`172.16/12`) are the same on every host and were kept. Maintainer emails in package vendors are
public and were kept.

## Totals

| Section   | linux-deb | linux-rpm | windows | linux-host |
| --------- | --------: | --------: | ------: | ---------: |
| packages  |       124 |       152 |     171 |   **2116** |
| processes |        22 |        18 |     375 |        492 |
| ports     |         5 |         — |     130 |         82 |
| hotfixes  |         0 |         — |      21 |          0 |
| netiface  |         1 |         1 |       8 |         13 |
| netaddr   |         1 |         1 |      10 |         15 |
| netproto  |         — |         — |      10 |         15 |

— here means not captured. The `linux-host` packages were fetched 500 of 2116, so its field survey covers those 500 only.
Real hosts go well past 100 packages, processes and ports, so all four lists are paged (at most
100 per call).

## Fields by OS

✓ present, ␣ present but always `" "`, — absent. "Some" means only some rows have it.

### os

| Field                      | Linux                     | Windows                        |
| -------------------------- | ------------------------- | ------------------------------ |
| `os.name`                  | ✓ `Ubuntu`, `Rocky Linux` | ✓ `Microsoft Windows 11 Home…` |
| `os.version`               | ✓ `24.04.3 LTS (Noble…)`  | ✓ `10.0.26200.9974`            |
| `os.major`, `os.minor`     | ✓                         | ✓ `10`, `0`                    |
| `os.codename`              | ✓ deb, — rpm              | —                              |
| `os.platform`              | ✓ `ubuntu`, `rocky`       | —                              |
| `os.build`                 | —                         | ✓ `26200.9974`                 |
| `os.display_version`       | —                         | ✓ `25H2`                       |
| `sysname`                  | ✓ `Linux`                 | —                              |
| `release`                  | ✓ kernel release          | —                              |
| `version`                  | ✓ kernel build string     | —                              |
| `os_release`               | —                         | ✓ `2009` (legacy; not shown)   |
| `architecture`, `hostname` | ✓                         | ✓                              |

`GET /agents` reports `os.platform: windows` for the same Windows agent, but syscollector doesn't.

### hardware

Identical on both: `cpu.{name,cores,mhz}`, `ram.{total,free,usage}` (KiB, KiB, percent),
`board_serial` (␣ in containers).

### netiface / netaddr / netproto

| Field               | Linux                                                | Windows                                |
| ------------------- | ---------------------------------------------------- | -------------------------------------- |
| netiface `adapter`  | —                                                    | ✓ adapter description                  |
| netiface `type`     | ✓                                                    | ✓, ␣ on the loopback                   |
| netiface `mtu`      | ✓                                                    | ✓, `4294967295` on the loopback (= -1) |
| netiface `mac`      | ✓                                                    | ✓, `00:00:00:00:00:00` on the loopback |
| netaddr `broadcast` | — on IPv6                                            | ␣ on IPv6                              |
| netaddr `netmask`   | ✓                                                    | — on `::1`                             |
| netproto `dhcp`     | always `unknown`                                     | `enabled` / `disabled`                 |
| netproto `gateway`  | ␣ except the default route, repeated on its IPv6 row | ␣ except the default route             |

netaddr and netproto have `scan.id` but no `scan.time`. Every netaddr and netproto row names an
interface that netiface lists.

### packages

| Field                 | deb   | rpm                                  | win / npm (Windows) | snap / pypi (linux-host) |
| --------------------- | ----- | ------------------------------------ | ------------------- | ------------------------ |
| `install_time`        | ␣     | `Fri Nov 13 00:29:43 2026` (no zone) | ISO, or ␣           | ISO (snap), ␣ (pypi)     |
| `size`                | bytes | bytes                                | always `0`          | bytes, `0` for pypi      |
| `multiarch`           | ✓     | —                                    | —                   | ␣                        |
| `priority`, `section` | ✓     | ␣, `Unspecified`                     | ␣                   | ␣                        |
| `source`              | ✓     | ␣                                    | ␣ (npm: a URL)      | ✓                        |
| `vendor`              | ✓     | ✓                                    | ✓, ␣, or absent     | ✓                        |
| `location`            | ␣     | ␣                                    | some                | ✓                        |

Windows reports globally installed npm packages (`format: npm`) next to its own (`win`).

### ports

| Field            | Linux                      | Windows              |
| ---------------- | -------------------------- | -------------------- |
| `state`          | TCP only; absent on UDP    | TCP; ␣ on UDP        |
| `remote.ip`      | ✓ (`0.0.0.0` on UDP)       | ✓ TCP; absent on UDP |
| `process`, `pid` | ✓; ␣ and `0` in containers | ✓                    |

Protocols seen: `tcp`, `udp`, `tcp6`, `udp6`.

### processes

| Field                                                           | Linux                                                      | Windows                                 |
| --------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------- |
| `pid`                                                           | ✓ string                                                   | ✓ string                                |
| `ppid`, `name`, `priority`, `nlwp`, `session`, `start_time`     | ✓                                                          | ✓                                       |
| `cmd`, `argvs`                                                  | some (not kernel threads)                                  | `cmd` ✓, `argvs` some                   |
| `euser` `ruser` `suser` `egroup` `rgroup` `sgroup` `fgroup`     | ✓                                                          | —                                       |
| `state`                                                         | ✓ `R` `S` `Z` …                                            | —                                       |
| `nice`, `pgrp`, `tgid`, `tty`, `processor`, `resident`, `share` | ✓                                                          | 6 of 375 rows, all `0`                  |
| `priority`                                                      | kernel priority (nice + 20); absent on some kernel threads | base priority (`8`, `13`)               |
| `vm_size`                                                       | KiB                                                        | bytes                                   |
| `size`, `resident`, `share`                                     | pages                                                      | `size` only, bytes (meaning unverified) |

On Linux `vm_size × 1024 / size` gives the page size (4096 on every row here). The Windows
`vm_size` tops out at 1.6 GB, so it is not the 64-bit virtual size; what it and `size` measure is
still to be checked against Task Manager in the lab.

### hotfixes

Windows only, and shaped differently from every other section: flat `scan_id` and `scan_time`
instead of a `scan` object.
