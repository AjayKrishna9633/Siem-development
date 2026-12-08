# Wazuh FIM (syscheck) API fixtures

Real replies from a Wazuh 4.14.10 manager for the lab agents `001` (Ubuntu 24.04 container) and
`002` (Rocky 9 container), captured 2026-12-08. `003` is registered but never connected.

| File                          | Request                                       | Reply                                                     |
| ----------------------------- | --------------------------------------------- | --------------------------------------------------------- |
| `linux-deb-files.json`        | `GET /syscheck/001?limit=3&sort=-date`        | 3 of the agent's 1,061 tracked files                      |
| `linux-deb-files-search.json` | `GET /syscheck/001?search=siemple-fim-diff`   | Files whose path contains the text                        |
| `linux-deb-file-exact.json`   | `GET /syscheck/001?file=/etc/ssh/sshd_config` | One file by exact path                                    |
| `linux-deb-no-registry.json`  | `GET /syscheck/001?type=registry_key&limit=1` | Empty: Linux has no registry                              |
| `linux-deb-last-scan.json`    | `GET /syscheck/001/last_scan`                 | `start` and `end` of the last scan                        |
| `linux-rpm-files.json`        | `GET /syscheck/002?limit=3`                   | Rocky files                                               |
| `linux-rpm-last-scan.json`    | `GET /syscheck/002/last_scan`                 |                                                           |
| `never-connected.json`        | `GET /syscheck/003?limit=1`                   | HTTP 400, error 2007 ("There is no database for agent")   |
| `run-scan.json`               | `PUT /syscheck?agents_list=001`               | HTTP 200, the agent in `affected_items`                   |
| `run-scan-unknown-agent.json` | `PUT /syscheck?agents_list=999`               | HTTP 200 with `failed_items` code 1701 (no such agent)    |
| `run-scan-not-active.json`    | `PUT /syscheck?agents_list=003`               | HTTP 200 with `failed_items` code 1707 (agent not active) |
| `limit-too-large.json`        | `GET /syscheck/001?limit=100001`              | HTTP 400, no error number                                 |

An unknown agent id gives the same 400 / 2007 as a never-connected one.

## What the replies say

- A file entry has `file`, `type` (`file`; `registry_key` / `registry_value` on Windows), `perm`,
  `uid`, `gid`, `uname`, `gname`, `size`, `inode`, `md5`, `sha1`, `sha256`, `mtime` (when the
  file changed), `date` (when Wazuh last recorded it) and `changes` (how many changes it has
  seen). `attributes` (Windows file attributes) is present on some entries and missing on
  others, even on the same agent.
- `search` matches part of the path (`/etc/hosts` also finds `/etc/hosts.allow`); `file` is an
  exact match.
- The list is the agent's **current** state. The history of changes is only in the alerts
  (`../wazuh-alerts/fim-linux.jsonl`).
- `PUT /syscheck` starts a scan at once: `last_scan.start` moved within 2 seconds, and a full scan
  of 1,058 files took under a second.

## How the shared agent.conf combines with the agent's own (checked on the Ubuntu agent)

The agent logs its effective settings when syscheck starts (`(6003): Monitoring path: …, with
options '…'`). With a `<syscheck>` block in the `default` group's `agent.conf`:

- A path in both: **the shared options win** (`/etc`, scheduled locally, became `realtime`).
- The agent's other paths are **kept** with their own options (`/bin`, `/boot`, `/usr/bin` stayed
  `scheduled`).
- New paths are **added** with their options (`report_changes`, `realtime`, `whodata`).
- `ignore` and `nodiff` lists are **combined**: the agent's defaults stay, the shared entries are
  added.
- Settings the shared block doesn't give (the 12-hour `frequency`) stay as the agent has them.
- `whodata` without auditd: `(6923) Who-data engine cannot start because Auditd is not running`,
  then `(6913) … Switching who-data to real-time`. The path is still watched, without the user.
