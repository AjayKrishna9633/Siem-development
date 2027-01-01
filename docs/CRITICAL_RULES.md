# Critical rules

Rules whose breach would lose evidence, leak a secret or let someone in. Each one is enforced by
a test that fails when the rule breaks, not only by code review. **GAP** marks a rule with no such
test yet.

Layer says where the rule is held: **database** (a trigger, constraint, lock or role the
database itself enforces), **code** (checked in the application), or **CI** (checked on every
push).

Adding or changing a critical rule: add the test and its row here in the same commit
([ENGINEERING_GATES.md](ENGINEERING_GATES.md)).

Paths are under `backend/tests/` unless they start with a folder of their own.

## Evidence

| Rule                                                                                                 | Enforced by                                                                                             | Layer           |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------- |
| The audit log is append-only: no update, delete or truncate, by SQL, the ORM or inside a transaction | `integration/audit-guarantees.test.ts` › the audit log cannot be rewritten                              | database        |
| An audit row gets the database's clock, never the caller's                                           | `integration/audit-guarantees.test.ts` › stamps the time itself                                         | database        |
| A role change or disable is refused, and rolls back, when its audit row can't be written             | `integration/audit-guarantees.test.ts` › refuses a role change… / refuses a disable…                    | code + database |
| Every role and status change is audited                                                              | `integration/users.test.ts` › records every role and status change                                      | code            |
| Alert notes are append-only                                                                          | `integration/alert-schema.test.ts` › keeps notes append-only                                            | database        |
| No secret-looking metadata key reaches the audit log, at any depth                                   | `unit/audit-redaction.policy.test.ts`, `unit/fuzz/audit-redaction.fuzz.test.ts`                         | code            |
| An alert line is stored even with characters Postgres refuses, so ingest can't stall                 | `integration/ingest-event-sink.test.ts` › stores all four lines…, `unit/fuzz/alert-parser.fuzz.test.ts` | code            |
| An event is counted in an alert at most once                                                         | `integration/alert-creation.test.ts` › never counts an event twice                                      | database        |

## Accounts and sessions

| Rule                                                                                                                                                                                          | Enforced by                                                                                                                                                                                   | Layer           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| There is always at least one active admin                                                                                                                                                     | `unit/admin-guard.test.ts`; `integration/admin-race.test.ts` › lets exactly one of two simultaneous mutual demotions through; `integration/users.test.ts` › never leaves zero admins          | code + database |
| An admin can't change their own role or status                                                                                                                                                | `unit/admin-guard.test.ts` › refuses an admin acting on their own account; `integration/users.test.ts`                                                                                        | code            |
| First-run setup creates exactly one admin, once                                                                                                                                               | `integration/setup-race.test.ts`; `integration/setup.test.ts` › answers 404 on every setup route from then on; `unit/system-settings.entity.test.ts`                                          | code + database |
| Invite links work exactly once, even when submitted twice at once                                                                                                                             | `integration/invites.test.ts` › accepts a link exactly once                                                                                                                                   | database        |
| Reset links work exactly once and expire                                                                                                                                                      | `integration/passwords.test.ts` › works exactly once / rejects an expired reset link                                                                                                          | code            |
| A password change signs out other sessions                                                                                                                                                    | `integration/passwords.test.ts` › signing out other sessions                                                                                                                                  | code            |
| A disabled user is cut off at once                                                                                                                                                            | `integration/users.test.ts` › cuts a disabled user off immediately                                                                                                                            | code            |
| Repeated wrong passwords lock the account                                                                                                                                                     | `unit/login.usecase.test.ts`; `integration/audit-events.test.ts` › records a lockout once                                                                                                     | code            |
| The refresh token never appears in a response body                                                                                                                                            | `unit/response-dtos.test.ts`                                                                                                                                                                  | code            |
| A reused refresh token revokes its whole session family; a replay within 10 s (two tabs racing) fails without revoking                                                                        | `unit/refresh-session.service.test.ts`, `integration/refresh-reuse.test.ts`                                                                                                                   | code            |
| A revoked session stays revoked: rotating a refresh token only extends a family that still exists (Redis `SET … XX`), so a sign-out racing a refresh wins; only a new sign-in starts a family | `unit/refresh-session.service.test.ts`, `unit/redis-cache.fallback.test.ts` (in-memory cache), `integration/redis-cache.test.ts` (real Redis)                                                 | code            |
| Login (10), refresh (60), verification-code requests (5) and guesses (10) are rate-limited per address per 15 minutes, and a forged `X-Forwarded-For` doesn't reset the count                 | `integration/auth-rate-limits.test.ts`                                                                                                                                                        | code            |
| Each route checks the permission for its action, and each use case checks it again                                                                                                            | `unit/permissions.policy.test.ts` (role matrix); per-route role tests such as `integration/users.test.ts` › keeps users.manage routes away from analysts and `integration/alerts-api.test.ts` | code            |

## Secrets

| Rule                                                                                             | Enforced by                                                                                                                             | Layer |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| The SMTP password never reaches a response, a log line or the audit log                          | `integration/email-settings.api.test.ts` › never puts the password in a response…                                                       | code  |
| The Telegram token is stored encrypted and never reaches a response, a log line or the audit log | `integration/alert-settings.api.test.ts` › stores the Telegram token encrypted…                                                         | code  |
| No secret is committed                                                                           | secretlint over every file git sees (`npm run check`, CI `security` job); fake test secrets only in the files `.secretlintignore` names | CI    |

## Isolation and least privilege

| Rule                                                                                                                                                      | Enforced by                                                                  | Layer    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------- |
| The enrollment service and shared install module never reach the API config, DI or Wazuh client                                                           | `unit/enroll-isolation.test.ts`                                              | code     |
| The enrollment service connects as `siemple_enroll`, which reads only what it needs                                                                       | `integration/enroll-role.test.ts`                                            | database |
| An enrollment key is handed out exactly once, even under concurrent requests                                                                              | `integration/enroll-endpoints.test.ts` › is handed out exactly once…         | database |
| The ingest role can insert events and keep its checkpoint, but can't read, change or delete events or touch other tables                                  | `integration/security-events.test.ts` › can't read, change or delete events… | database |
| Domain imports nothing outside domain and no package; application never imports infrastructure or presentation; presentation never imports infrastructure | `unit/layer-boundaries.test.ts`                                              | code     |

## Untrusted input

| Rule                                                                      | Enforced by                                                                                                                                                                       | Layer |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| A detection rule's values are always bound parameters, never SQL text     | `unit/fuzz/rule-condition-query.fuzz.test.ts`                                                                                                                                     | code  |
| No SQL is built by joining strings, and no request input reaches SQL text | `.semgrep/sql.yml` (`npm run check:full`, CI `security` job). It can't follow a value into another function: a repository that interpolates its argument is caught only in review | CI    |
| No exported CSV cell can start a spreadsheet formula                      | `unit/audit-csv.test.ts`, `unit/fuzz/audit-csv.fuzz.test.ts`                                                                                                                      | code  |
| No production dependency has a known high or critical vulnerability       | `npm audit --omit=dev --audit-level=high` in both packages (`npm run check:full`, CI `security` job)                                                                              | CI    |
| No `console` outside the CLI and no explicit `any`                        | ESLint (`backend/eslint.config.js`, `frontend/eslint.config.js`)                                                                                                                  | CI    |
