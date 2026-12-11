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

The agents' live FIM settings, captured 2026-12-11 with SIEMple's baseline version 4 on both
agents:

| File                                     | Request                                    | Reply                                                     |
| ---------------------------------------- | ------------------------------------------ | --------------------------------------------------------- |
| `linux-deb-config-whodata-fallback.json` | `GET /agents/001/config/syscheck/syscheck` | The settings Ubuntu runs now, with no auditd              |
| `linux-rpm-config-whodata-fallback.json` | `GET /agents/002/config/syscheck/syscheck` | The same on Rocky                                         |
| `config-not-active.json`                 | `GET /agents/003/config/syscheck/syscheck` | HTTP 400, error 1740 ("only available for active agents") |
| `config-unknown-agent.json`              | `GET /agents/999/config/syscheck/syscheck` | HTTP 404, error 1701                                      |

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

## The SIEMple baseline's FIM settings (checked on the Ubuntu and Rocky agents)

Version 2 of the SIEMple block (`src/domain/policies/collection-baseline.policy.ts`) adds a
`<syscheck>` section. `../wazuh-agent-conf/default-baseline-v1.conf` is the version 1 file a
4.14 manager stored, used to test the upgrade. `default-baseline-v2.conf` is generated, not
captured: version 2's policy merged into that v1 file, then re-indented with blank lines dropped
the way Wazuh saves it. It tests the upgrade to version 3 (noise ignores). What was checked live:

- **Overlapping paths: the most specific entry wins.** `/etc` without `report_changes` and
  `/etc/ssh/sshd_config` with it: a change to `sshd_config` came with its diff, a change to
  another file in `/etc` without.
- **Paths that don't exist yet are accepted.** A listed file that appears later inside a watched
  folder is reported as `added` in real time. A listed _folder_ that doesn't exist when syscheck
  starts (`/var/spool/cron` on a host without cron) is only watched from the next scan.
- **Wildcards** (`/home/*/.ssh`) are expanded at start (`Monitoring path: '/home/ubuntu/.ssh'`)
  and again at each scan: a new user's `.ssh` appeared as `added` (mode `scheduled`) at the next
  scan and was watched in real time with diffs after it.
- **`sregex` has `^`, `$` and `|` only.** `^/etc/(passwd|shadow)-$` loaded without complaint and
  matched nothing; `^/etc/passwd-$|^/etc/shadow-$` works. `[^/]` doesn't work either, so the
  private-key nodiff is the substring `/.ssh/id_`. sregex nodiff entries aren't listed in the
  agent's log at start (the plain ones are, as `(6004) No diff for file`). Proven by a change to
  a `.ssh/id_rsa` inside a `report_changes` folder: "Diff truncated due to 'nodiff'
  configuration detected for this file."
- **Diffs need the `diff` program on Linux.** Without it (a minimal Rocky image) the agent logs
  `ERROR: (6714): Command diff output an error` and the alert arrives with no `diff` field. After
  `dnf install diffutils` the next change came with a diff against the last copy Wazuh had
  kept.
- **An `added` alert has no diff** (Wazuh keeps a first copy and diffs later changes).
- Both agents loaded the block with no errors; the only warnings are 6923 / 6913 (no auditd).

## Whodata that couldn't start (checked 2026-12-11, for the Files tab notices)

Neither lab container runs auditd. With baseline version 4 (whodata on every path), both agents
logged `WARNING: (6923): Who-data engine cannot start because Auditd is not running.` and then
`WARNING: (6913): Who-data engine could not start. Switching who-data to real-time.` The
agent's live settings then list those paths with `realtime` and without `check_whodata`, which
is how the Files tab knows. The agent builds that answer from what it runs now, not from the
configuration file (`getSyscheckConfig` in Wazuh's `syscheckd/src/config.c`). Not seen in the lab
yet: an agent where whodata works (`check_whodata` in the list; Windows, or Linux with auditd),
and Windows paths in this answer. See the lab checklist.

The diff test was repeated the same day: with `diff` moved away on the Rocky agent, a change to
`/etc/crontab` logged `(6714)` and its alert came without `diff`
(`../wazuh-alerts/fim-diff-missing.jsonl`). A file the agent hadn't recorded yet came as `added`
without trying a diff, so only `modified` changes count as evidence.

- Not checked here (no Windows agent in this lab): the Windows part, including the
  `C:\Users\*` and `HKEY_USERS\*` wildcards and registry `report_changes`. See the lab checklist.
