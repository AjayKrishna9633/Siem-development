# Wazuh rules API fixture

`rules-sshd.json` is a real reply from a Wazuh 4.14.10 manager, captured 2026-12-29:
`GET /rules?status=enabled&select=id,level,mitre,relative_dirname&sort=+id&limit=8`, starting at rule 5710.

- `mitre` is a list of technique ids, empty when the rule has none.
- `relative_dirname` is `ruleset/rules` for Wazuh's own rules and `etc/rules` for the site's.
- A rule changed with `overwrite="yes"` comes back twice, once from each folder: the API lists the
  files and doesn't merge them (`wazuh/rule.py`).
