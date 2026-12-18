# Wazuh SCA (security configuration assessment) API fixtures

Real replies from a Wazuh 4.14.10 manager, captured 2026-12-18 through the API the app uses
(port 55000, JWT from `POST /security/user/authenticate`). The lab containers `001` / `002` from
the FIM fixtures no longer exist; these come from the agents enrolled that day:

| Agent          | OS                                     | State when captured       | Policy                               |
| -------------- | -------------------------------------- | ------------------------- | ------------------------------------ |
| `000`          | Amazon Linux 2023 (the manager itself) | active                    | `cis_amazon_linux_2023` (183 checks) |
| `003` Shine    | Windows 11                             | disconnected              | `cis_win11_enterprise` (482 checks)  |
| `004` Ajay     | Windows 11                             | active                    | `cis_win11_enterprise` (482 checks)  |
| `006` Don-Soby | Ubuntu 24.04                           | pending (had been active) | `cis_ubuntu24-04` (279 checks)       |

| File                                 | Request                                                      | Reply                                           |
| ------------------------------------ | ------------------------------------------------------------ | ----------------------------------------------- |
| `policies-ubuntu.json`               | `GET /sca/006`                                               | 1 policy                                        |
| `policies-amazon-manager.json`       | `GET /sca/000`                                               | 1 policy                                        |
| `policies-windows.json`              | `GET /sca/004`                                               | 1 policy                                        |
| `policies-windows-disconnected.json` | `GET /sca/003`                                               | Same shape; reads work for a disconnected agent |
| `checks-ubuntu.json`                 | `GET /sca/006/checks/cis_ubuntu24-04?limit=20&sort=+id`      | page 1 of 279                                   |
| `checks-ubuntu-failed.json`          | same, `&result=failed`                                       | 20 of 113                                       |
| `checks-ubuntu-na.json`              | same, `&result=not applicable`                               | 20 of 53                                        |
| `checks-search.json`                 | same, `&search=ssh`                                          |                                                 |
| `checks-windows.json`                | `GET /sca/004/checks/cis_win11_enterprise?limit=20&sort=+id` | registry checks                                 |
| `checks-windows-disconnected.json`   | `GET /sca/003/checks/cis_win11_enterprise?limit=3`           |                                                 |
| `unknown-agent.json`                 | `GET /sca/999`                                               | HTTP 200, `failed_items` code 1701              |
| `checks-unknown-agent.json`          | `GET /sca/999/checks/<policy>`                               | same, code 1701                                 |
| `unknown-policy.json`                | `GET /sca/006/checks/no_such_policy`                         | HTTP 200, empty, **no error**                   |
| `bad-result.json`                    | `...&result=bogus`                                           | HTTP 200, empty, **no error**                   |
| `limit-too-large.json`               | `...?limit=100001`                                           | HTTP 400, no error number                       |

## Field shapes

Policy (`GET /sca/{id}`, `data.affected_items[]`):
`policy_id`, `name`, `description`, `references` (**one string**, not an array), `pass`, `fail`,
`invalid`, `total_checks`, `score`, `start_scan`, `end_scan`, `hash_file`. All counts and `score`
are numbers. `start_scan` / `end_scan` are ISO strings with an offset
(`2026-12-18T04:32:06+00:00`); in every capture they were non-null, and **start equals end**, so
the scan duration can't be shown. `invalid` is the not-applicable count
(`pass + fail + invalid = total_checks`, checked on all four). `score` is
`pass / (pass + fail)` rounded (50 / 96 = 52).

Check (`GET /sca/{id}/checks/{policy_id}`, `data.affected_items[]`):
`id` (**number**), `policy_id`, `title`, `description`, `rationale`, `remediation`, `condition`
(`all` / `any` / `none`), `result`, `reason`, `compliance`, `rules`, plus optional strings.

- `result` is `"passed"`, `"failed"` or `"not applicable"` (with spaces). Never empty in 944
  checks.
- `reason` is always present but `""` unless `result` is `not applicable`, where it says why
  ("Could not open dir '/etc/dconf/db/gdm.d'", "Invalid path or wrong permissions to run command
  'sshd -T'").
- `compliance` is an array of `{ "key", "value" }`; `value` is **one comma-separated string**
  (`"T1078,T1078.001"`), never nested. Keys seen: `cis`, `cis_csc_v7`, `cis_csc_v8`,
  `cmmc_v2.0`, `hipaa`, `iso_27001-2013`, `mitre_mitigations`, `mitre_tactics`,
  `mitre_techniques`, `nist_sp_800-53`, `pci_dss_v3.2.1`, `pci_dss_v4.0`, `pci_dss_3.2.1`,
  `pci_dss_4.0`, `soc_2`. Windows has both `pci_dss_v3.2.1` and `pci_dss_3.2.1`.
- `rules` is an array of `{ "type", "rule" }`. Types seen: `command`, `file`, `directory`,
  `registry`, `numeric`. The `rule` text is Wazuh's rule language
  (`d:/etc/dconf/db/gdm.d -> r:\. -> r:^disable-user-list...`).
- Targets are top-level optional **strings**, not arrays: `command` (207 of 279 on Ubuntu),
  `file`, `directory`, `registry` (443 of 482 on Windows). A check can have several of them.
  `process` never appeared in 944 checks.
- `references` is optional (36 of 279 on Ubuntu); a string, comma or space separated.
- Paging: `total_affected_items` is the policy's total for the filter; `sort=+id` is stable.

## Failure cases

- Unknown agent: HTTP **200**, `failed_items[0].error.code` **1701**, `error: 1`.
- Unknown policy id: HTTP **200**, empty `affected_items`, `error: 0`. Indistinguishable from a
  policy with no checks, so the policy list has to be checked to tell them apart.
- Unsupported `result` value: HTTP 200, empty, no error.
- `limit` over 100000: HTTP 400.
- A disconnected (`003`) and a pending (`006`) agent still return their last results: no 1707.
- Not captured: a registered agent that never connected (none exists now). Expect 2007 as for
  syscheck, unconfirmed.
