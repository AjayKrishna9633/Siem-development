# Wazuh alert fixtures

Real lines from `/var/ossec/logs/alerts/alerts.json` on a Wazuh 4.14.10 manager: the file the
ingest service tails. One JSON object per line, as Wazuh writes them.

| File          | Agents                                                                 | Captured        |
| ------------- | ---------------------------------------------------------------------- | --------------- |
| `linux.jsonl` | `inv-ubuntu` (Ubuntu 24.04 container), `inv-rocky` (Rocky 9 container) | lab, 2026-12-05 |
| Windows       | not captured yet: needs a Windows agent (lab PC)                       |                 |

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

## Size

594 to 4,641 bytes per line, median 762. An idle agent produces a few alerts a day; package
installs and SCA scans produce bursts of hundreds.
