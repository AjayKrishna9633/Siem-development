# Wazuh alert fixtures

Real lines from `/var/ossec/logs/alerts/alerts.json` on a Wazuh 4.14.10 manager: the file the
ingest service tails. One JSON object per line, as Wazuh writes them.

| File                     | Agents                                                                                                                                     | Captured                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| `linux.jsonl`            | `inv-ubuntu` (Ubuntu 24.04 container), `inv-rocky` (Rocky 9 container)                                                                     | lab, 2026-12-05                |
| `fim-linux.jsonl`        | `inv-ubuntu`: file integrity (syscheck) alerts, one of each kind                                                                           | lab, 2026-12-08                |
| `fim-diff-missing.jsonl` | `/etc/crontab` modified on `inv-ubuntu` (with its diff) and on `inv-rocky` with `diff` moved away (no `diff` field; the agent logged 6714) | lab, 2026-12-11                |
| `windows.jsonl`          | One Windows agent: two failed logons (event 4625, rule 60122), one with a source address and one without                                   | lab, 2026-12-13 and 2026-12-16 |
| `malware.jsonl`          | Three Windows agents: Microsoft Defender events; one Windows and one Linux agent: rootcheck alerts                                         | lab, 2026-12-07 to 2026-12-31  |

## Windows logon failures (`windows.jsonl`)

Taken from the stored events, so the keys are in Postgres's `jsonb` order, not Wazuh's. Redacted:
the computer and account name (`WIN-LAB01`), the agent's name and IP, the account's SID and one
program path. Everything else is as captured.

Without a source address, Windows writes `-` in the message text and Wazuh leaves `ipAddress` out
of `eventdata`.

## Defender and rootcheck (`malware.jsonl`)

Taken from the stored events, like `windows.jsonl`. Redacted: computer, agent and account names,
and agent IPs. Everything else is as captured.

| Line | Rule  | What it is                                                                       |
| ---- | ----- | -------------------------------------------------------------------------------- |
| 1    | 62123 | Defender event 1116: found the EICAR test file, a harmless file for testing      |
| 2    | 62124 | Defender event 1117: put that file in quarantine, five seconds later             |
| 3    | 62128 | Defender event 1150: running and healthy. Not a finding                          |
| 4    | 62154 | Defender event 5007: configuration changed. Not a finding                        |
| 5    | 62120 | Defender event 1013: deleted its malware history. Not a finding                  |
| 6    | 513   | rootcheck: an antivirus site in the Windows hosts file                           |
| 7–9  | 521   | rootcheck: files of one Docker container "hidden from stats", from the same scan |

- Defender's `eventdata` keys contain spaces: `threat Name`, `action Name`, `detection ID`. Their
  case varies between events: `engine Version` on 1116, `engine version` on 1150.
- `path` is a list, and can hold the download address, a process ID and its start time:
  `file:_C:\\…; webfile:_C:\\…|https://…|pid:13176,ProcessStart:…`.
- On 1116 `action Name` is `Not Applicable`: nothing has been done yet.
- rootcheck puts the path in `data.file` on rule 513. On 521 there is no `data.file`, and the path
  is inside `data.title`.

Not captured: Defender events 1006, 1007, 1008, 1009, 1015, 1118 and 1119, and rootcheck's messages
about hidden processes, hidden ports and trojaned files.

## FIM alerts (`fim-linux.jsonl`)

Made by changing files under a real-time, `report_changes` test path on the Ubuntu agent: a
content change, a content change to a `nodiff` file, a permission change, an owner and group
change, a file added and deleted, a change to `/etc/ssh/sshd_config`, and a change under a
`whodata` path on a host without auditd (it fell back to real-time). A change to an `ignore`d
file produced no alert, as expected.

| Rule | Level | `syscheck.event` | Groups                                                    |
| ---- | ----- | ---------------- | --------------------------------------------------------- |
| 550  | 7     | `modified`       | `ossec, syscheck, syscheck_entry_modified, syscheck_file` |
| 554  | 5     | `added`          | `…, syscheck_entry_added, …`                              |
| 553  | 7     | `deleted`        | `…, syscheck_entry_deleted, …`; MITRE T1070.004, T1485    |

The `syscheck` block:

- Always: `path`, `mode` (`realtime`, `whodata` or `scheduled`), `event`, and the file as it is
  now in `*_after` fields: `size_after`, `perm_after`, `uid_after`, `gid_after`, `uname_after`,
  `gname_after`, `inode_after`, `mtime_after`, `md5_after`, `sha1_after`, `sha256_after`. A
  **deleted** file's alert also uses `*_after` for the file as it last was.
- On `modified`, only what changed has a `*_before` value, and `changed_attributes` names it:
  `size,mtime,md5,sha1,sha256` for content; `permission`; `uid,gid,user_name,group_name`.
- `diff` only on paths with `report_changes`, and not always a diff: either the changed lines
  (`1a2\n> a=2`), or the text `No content changes were found for this file.` (a metadata-only
  change), or `Diff truncated due to 'nodiff' configuration detected for this file.` (the file's
  content never left the host).
- No `audit` block (user, process) here: the host has no auditd. Windows and Linux-with-auditd
  `whodata` alerts are not captured yet.

A change to `/etc/hosts` gave no real-time alert: in a container it's a file Docker mounts, which
directory watching doesn't see. On a real host it's an ordinary file.

## How they were made

The agents got `rsyslog`, `sshd` and `sudo`, an `auth.log` / `secure` `<localfile>`, and real-time
FIM on `/etc`. Then a script added and removed a user and a group, ran `sudo` with a wrong
password, without rights and with rights, tried SSH as 12 unknown users and as root, changed
files in `/etc`, and installed and removed a package. That gave 559 alerts in about five minutes.

They were trimmed to one line per shape (rule id, agent, the set of top-level keys and the set of
`data` keys), keeping the shortest line of each: 36 lines. Nothing is redacted: the hosts are
throwaway containers, the users are `alice` and `nobodyN`, and the addresses are Docker's
`172.22.0.x` and loopback.

## What the 559 alerts contained

| Source                         | Alerts | Rules                                                        |
| ------------------------------ | -----: | ------------------------------------------------------------ |
| dpkg (package installs)        |    305 | 2901, 2902, 2903, 2904                                       |
| File integrity (syscheck)      |    122 | 550 changed, 553 deleted, 554 added                          |
| SCA (CIS benchmark results)    |     93 | 19003, 19004 summaries; 19010, 19014, 19015 status changes   |
| Authentication (sshd, PAM, su) |     25 | 5301, 5501–5503, 5555, 5710, **5712 brute force (level 10)** |
| Users and groups               |      4 | 5901, 5902 (level 8), 5903                                   |
| sudo                           |      3 | 5403, 5405                                                   |
| Wazuh itself                   |      7 | 503, 506, 11                                                 |

Rocky produced no SSH or sudo alerts: in a container without systemd its rsyslog reads only the
journal, so nothing reached `/var/log/secure`. A real Rocky host logs them.

## Fields

Always present: `timestamp`, `id`, `rule.id`, `rule.level`, `rule.groups`, `rule.mail`,
`agent.id`, `agent.name`, `manager.name`, `decoder.name`, `location`.

Sometimes missing, so the parser must not require them:

- `rule.description`: missing on rule 11 (`stats`, "the average number of logs … We reached …").
- `agent.ip`: missing on rule 11 and on alerts from the manager itself (agent `000`). It also
  changes when a container agent reconnects (`172.22.0.3` became `.7`).
- `full_log`: missing on SCA alerts.
- `data` (432 of 559), `syscheck` (123), `rule.mitre` (109), `predecoder` (32),
  `previous_output` (1, the brute-force alert: the 7 lines that led to it).
- The compliance maps (`pci_dss`, `gdpr`, `hipaa`, `nist_800_53`, `tsc`, `gpg13`, `cis`,
  `iso_27001-2013`, …) vary by rule.

Odd but real: the rule 11 alert carries a `syscheck` block left over from the previous FIM event.
Only `rule.groups` says what an alert is; don't infer it from which blocks are present.

`timestamp` is `2026-12-05T11:24:09.496+0000` (no colon in the offset); `new Date()` in Node
parses it. `id` is `<epoch seconds>.<byte offset in the day's file>`, unique per manager.

Useful `data` fields seen: `srcip`, `srcport`, `srcuser`, `dstuser`, `uid`, `euid`, `command`,
`pwd`, and for dpkg `package`, `version`, `arch`, `dpkg_status`.

## How the file rotates

Seen on the same manager, with `<rotate_interval>10m</rotate_interval>` set for a while to force
a rotation (removed afterwards; by default Wazuh rotates at midnight):

- `alerts.json` is a **hard link** to the current dated file, `alerts/2026/Dec/ossec-alerts-05.json`
  (same inode, link count 2).
- On rotation Wazuh creates a new dated file (`ossec-alerts-05-001.json` for a second file on the
  same day; the next day's `ossec-alerts-06.json` at midnight) and points `alerts.json` at it. The
  old file keeps its inode and stays complete, now with link count 1.
- Later, a finished day is gzipped (`ossec-alerts-03.json.gz`, with a `.json.sum` checksum file)
  and the plain file removed. A day with no alerts leaves only the `.sum`.
- Restarting the manager does **not** rotate: `alerts.json` keeps its inode and Wazuh appends.
- Ownership is `wazuh:wazuh` (uid and gid 999); `alerts/` and the dated folders are `750`, the
  files `640`. A reader needs group 999, read-only.

So the reader can't track `alerts.json` by name alone. It keeps the open file and reads it to
the end after `alerts.json` changes inode (an open file stays readable even once Wazuh gzips and
removes it), then opens the new one. Its saved position should name the **dated file** plus a byte
offset, so that after a long stop it can find the file again, or its `.gz`, and continue in order.

## Characters Postgres refuses (`bad-characters.jsonl`)

Not captured: the rule 5712 alert from `linux.jsonl`, each line with one character that Postgres
`jsonb` rejects, written as a JSON escape so the file stays plain ASCII. Before the fix, one such
line failed its whole batch and the ingester retried the same offset forever.

| Line | What is wrong                                     |
| ---- | ------------------------------------------------- |
| 1    | NUL (`\u0000`) in a key under `data`              |
| 2    | A lone surrogate (`\ud800`) in `full_log`         |
| 3    | A lone surrogate (`\udfff`) in a key under `data` |

## Size

594 to 4,641 bytes per line, median 762. An idle agent produces a few alerts a day; package
installs and SCA scans produce bursts of hundreds.
