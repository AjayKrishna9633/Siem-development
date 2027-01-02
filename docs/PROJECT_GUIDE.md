# SIEMple — Project Guide

A complete walkthrough of the codebase for review preparation. Every file path is a link: open this file in VS Code's Markdown preview (`Ctrl+Shift+V`) and click through to the code as you read.

This guide describes the **self-hosted, single-organization** design on `feat/self-hosted-auth`. The earlier multi-tenant SaaS design (super admin, companies) is gone; section 19 explains what changed and why.

---

## Contents

1. [What SIEMple is](#1-what-siemple-is)
2. [Tech stack](#2-tech-stack)
3. [The big picture: layers](#3-the-big-picture-layers)
4. [Folder map](#4-folder-map)
5. [Life of a request, line by line](#5-life-of-a-request-line-by-line)
6. [Dependency injection (Inversify)](#6-dependency-injection-inversify)
7. [Roles and permissions](#7-roles-and-permissions)
8. [Database: tables, migrations and indexes](#8-database-tables-migrations-and-indexes)
9. [Redis / cache keys](#9-redis--cache-keys)
10. [Constants and configuration](#10-constants-and-configuration)
11. [Validation and errors](#11-validation-and-errors)
12. [Security model](#12-security-model)
13. [Features and flows](#13-features-and-flows)
14. [The audit log](#14-the-audit-log)
15. [API reference](#15-api-reference)
16. [Frontend architecture](#16-frontend-architecture)
17. [Testing](#17-testing)
18. [Operating an install](#18-operating-an-install)
19. [What changed from the SaaS design](#19-what-changed-from-the-saas-design)
20. [Likely review questions](#20-likely-review-questions)
21. [Known limitations and next steps](#21-known-limitations-and-next-steps)

---

## 1. What SIEMple is

SIEMple is a SIEM (Security Information and Event Management) console sold as a **self-hosted product**: each customer installs it on their own server. **One install = one organization.** There is no vendor account inside an install and no list of companies.

This branch covers **who can sign in and what they can do**:

- The first administrator is created through a **first-run setup** that only someone with access to the server's log can complete.
- Administrators **invite** people by email and role; nobody signs up on their own.
- People can **reset a forgotten password** through a single-use link, sent by email when the server has email, or handed over by an administrator when it doesn't.
- Every security-relevant action lands in an **append-only audit log**.

The three roles:

| Role (code value) | Shown as       | What they do                                                         | Lands on     |
| ----------------- | -------------- | -------------------------------------------------------------------- | ------------ |
| `t1_analyst`      | Tier 1 Analyst | Watch the alert queue: view, triage, close false positives, escalate | `/dashboard` |
| `t2_analyst`      | Tier 2 Analyst | Tier 1, plus work escalated alerts and edit detection rules          | `/dashboard` |
| `admin`           | Administrator  | Everything, including users, settings and the audit log              | `/dashboard` |

Defined in [UserRole.ts](../backend/src/domain/enums/UserRole.ts); what each can do is in [permissions.policy.ts](../backend/src/domain/policies/permissions.policy.ts) (section 7).

---

## 2. Tech stack

| Part                 | Technology                                                                | Why                                                           |
| -------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Backend              | Node.js + TypeScript (strict), run by `tsx`                               | Type safety; no build step in development                     |
| HTTP                 | Express 5                                                                 | Routing and middleware                                        |
| Validation           | Zod 4                                                                     | Request schemas that also clean the data                      |
| Dependency injection | Inversify 8                                                               | Classes depend on interfaces, wired in one place              |
| Database             | PostgreSQL via TypeORM 1, **schema managed by migrations**                | Users, settings, links, audit log                             |
| Cache                | Redis via `ioredis` (in-memory fallback)                                  | Refresh sessions, email-change codes                          |
| Passwords            | bcrypt, cost 12                                                           | Slow, salted hashing                                          |
| Tokens               | JWT (`jsonwebtoken`, HS256) + opaque random tokens                        | Access tokens; refresh, setup, invite and reset links         |
| Email                | Nodemailer, **optional** (any SMTP server)                                | Invitations, reset links, notices                             |
| Frontend             | React 19, Vite, Tailwind CSS 4, Zustand, Axios, React Router              | UI                                                            |
| Tests                | Vitest + Supertest against a real Postgres                                | Unit and integration                                          |
| Quality gates        | ESLint, Prettier, Husky + lint-staged, commitlint, `verify-standards.cjs` | Run on every commit                                           |
| Deeper checks        | fast-check (fuzz), Stryker (mutation), secretlint, Semgrep, `npm audit`   | `npm run check` / `check:full`, CI, the Claude Code Stop hook |
| Health logs          | Grafana Alloy 1.21 (collector), Loki 3.7 (storage), Grafana 13 (viewer)   | Is SIEMple itself healthy? Its own containers' logs           |
| Packaging            | Docker (Node and nginx on Alpine), Compose, Caddy, GitHub Actions + GHCR  | One-command self-hosted install (section 18)                  |

---

## 3. The big picture: layers

The backend follows **Clean Architecture**: four layers, dependencies pointing **inward only**.

```
 ┌──────────────────────────────────────────────────────────────┐
 │ PRESENTATION   routes · controllers · middlewares · validators│  ← knows HTTP / Express
 │                (plus src/cli: terminal entry points)          │
 │  ┌────────────────────────────────────────────────────────┐  │
 │  │ APPLICATION   use cases · interfaces (ports) · types    │  │  ← business workflows
 │  │  ┌──────────────────────────────────────────────────┐  │  │
 │  │  │ DOMAIN   entities · enums · policies · errors     │  │  │  ← pure rules, no libraries
 │  │  └──────────────────────────────────────────────────┘  │  │
 │  └────────────────────────────────────────────────────────┘  │
 │ INFRASTRUCTURE  TypeORM repos · migrations · Redis · bcrypt · │  ← implements the ports
 │                 JWT · email · opaque tokens                   │
 └──────────────────────────────────────────────────────────────┘
```

| Layer          | Folder                                                      | May import                 | Example                                                        |
| -------------- | ----------------------------------------------------------- | -------------------------- | -------------------------------------------------------------- |
| Domain         | [backend/src/domain](../backend/src/domain)                 | Only the domain            | `SystemSettings.completeSetup()` refuses to run twice          |
| Application    | [backend/src/application](../backend/src/application)       | Domain                     | `AcceptInviteUseCase` decides how an invitation is accepted    |
| Infrastructure | [backend/src/infrastructure](../backend/src/infrastructure) | Application ports + domain | `TypeOrmAuthTokenRepository` implements `IAuthTokenRepository` |
| Presentation   | [backend/src/presentation](../backend/src/presentation)     | Application + domain       | `InviteController.accept` turns HTTP into a use-case call      |

**Why it matters:** use cases depend on interfaces (`IUserRepository`, `IEmailService`…), never on TypeORM or Nodemailer. The unit tests replace them with in-memory fakes; the email service can be "not configured" without any use case knowing how.

**Composition roots** — the only places that wire concrete classes together: [server.ts](../backend/src/server.ts) (HTTP server), [cli/setup-token.ts](../backend/src/cli/setup-token.ts) and [cli/reset-admin.ts](../backend/src/cli/reset-admin.ts) (terminal commands), all using [di/index.ts](../backend/src/infrastructure/di/index.ts).

---

## 4. Folder map

### Backend — [backend/src](../backend/src)

```
server.ts                 Start-up: connect DB, run migrations, setup-token banner, listen
app.ts                    Express app: trust proxy, helmet, CORS, setupGuard, routes, errors
cli/                      Terminal commands: setup-token, reset-admin, the setup banner
ingest/                   The ingest service (own entry and image): Wazuh alerts.json → security_events
enroll/                   The enrollment service (own entry and image)
config/
  env.config.ts           Reads and validates .env with Zod; exits if something is wrong
domain/                   ── pure business rules ──
  entities/               User, SystemSettings
  enums/                  UserRole, UserStatus, Permission, AuthTokenType, AuditAction,
                          AppErrorCode, ErrorMessage, SuccessMessage, HttpStatusCode
  policies/               permissions.policy (role → permissions), credentials.policy
  constants/              security.ts (lifetimes, bcrypt cost, lockout), types.ts (DI tokens)
  types/                  Props shapes for entities
  errors/                 AppError (expected failures), DomainError (rule violations)
application/              ── workflows ──
  use-cases/setup/        First-run setup: issue token, verify, complete, status
  use-cases/invites/      Invite, resend, revoke, list, preview, accept
  use-cases/password-reset/ Forgot password, preview, reset, admin link, recovery link
  use-cases/users/        List users, change role, disable/enable, admin guards
  use-cases/auth/         Login, refresh, logout, current user, profile, session check
  use-cases/account/      Change password, change email
  use-cases/detection-rules/ SIEMple's own rules: the engine, and list, create, change, archive
  use-cases/hunts/        Threat hunting: search events by rule conditions, and saved hunts
  use-cases/malware/      Malware findings: Defender and rootcheck events, grouped
  use-cases/shared/       assertPermission, session building
  interfaces/             Ports: repositories, services, use cases
  types/use-case/         Input/output shapes
infrastructure/           ── technology ──
  database/models/        TypeORM tables: users, system_settings, auth_tokens, audit_logs
  database/migrations/    Every schema change, in order (section 8)
  database/repositories/  TypeORM implementations of the repository ports
  redis/                  Redis client + cache service with in-memory fallback
  services/               bcrypt, JWT, refresh sessions, opaque tokens, auth tokens,
                          email, auth mailer, security mailer, verification codes,
                          audit service
  context/                AsyncLocalStorage request scope (request id, IP, actor)
  database/queries/       Pure SQL builders (the audit log filter)
  services/templates/     Email HTML/text
  di/                     The Inversify container and every binding
presentation/             ── HTTP ──
  routes/                 URL → middleware chain → controller method
  controllers/            Read the request, call one use case, send the response
  middlewares/            authenticate, authorize, setupGuard, validate, catchAsync, errors
  validators/             Zod schemas
  http/                   actorFrom/idParamFrom, requestContextFrom, refresh cookie,
                          rate-limiter factory, ApiResponse
tests/ (next to src)      unit/, integration/, helpers/, setup-env.ts
```

### Frontend — [frontend/src](../frontend/src)

```
App.tsx                   Routes and guards
store/auth.store.ts       Zustand: user, isAuthenticated, login/logout/restoreSession
services/                 api.ts (Axios + refresh + SETUP_REQUIRED redirect),
                          auth, users and setup services
pages/auth/               Login, Setup, AcceptInvite, ForgotPassword, ResetPassword
pages/settings/           Profile, UserManagement, InviteUser
components/ui/            Generic building blocks (Button, Modal, Table, ConfirmDialog…)
components/common/        Shared pieces (LinkDeliveryDetails, ListToolbar, LocalTime…), and
                          SettingsTabs / settingsPages: the Settings home and its tabs
components/users/         UserTable, InviteUserForm, invite/reset dialogs, role and status dialogs
components/profile/       Change password / change email dialogs
features/dashboard/       The Dashboard page: tiles, agent table, links into the other pages
features/audit/           The audit log page: api, table, filters, detail drawer, URL filter state
features/events/          The Events page and the agent Events tab: api, table, filters, drawer
features/rules/           The Detection rules page: table, drawer, form, the rule as a sentence
features/hunt/            The Threat hunting page: form, results, the hunt in the URL, saved hunts
features/malware/         The Malware page: findings table, filters, drawer
features/mitre/           The MITRE ATT&CK page: matrix, filters, technique drawer; and the ATT&CK
                          names, tactics and version (generated data)
features/fim/             The File integrity page and the agent Files tab: api, table, filters,
                          change drawer with before/after and diff, Scan now, the notices
                          on what the agent can't record
features/fim-settings/    Settings → File integrity: path lists per OS, SIEMple's defaults
features/sca/             The agent Configuration assessment tab: policy card, score chart, checks table,
                          check drawer (Wazuh SCA, read only)
lib/                      permissions (can, homePathFor), roles, password, validation, errors
types/auth.ts             Shapes returned by the API
```

---

## 5. Life of a request, line by line

Example: an administrator invites an analyst. The browser sends `POST /api/users/invites` with `{ "email": " Ana@Acme.co ", "role": "t1_analyst" }`.

**1 — Frontend.** [InviteUserForm.tsx](../frontend/src/components/users/InviteUserForm.tsx) checks the email, then calls `usersService.invite(...)` ([users.service.ts](../frontend/src/services/users.service.ts)). The Axios instance in [api.ts](../frontend/src/services/api.ts) adds `Authorization: Bearer <accessToken>`.

**2 — Global middleware** ([app.ts](../backend/src/app.ts)), in order:

1. `trust proxy` (only if `TRUST_PROXY` is set) — makes `req.ip` the real client behind a reverse proxy.
2. **`httpLogger`** ([http-logger.ts](../backend/src/infrastructure/logging/http-logger.ts)) — gives the request an id (returned as `X-Request-Id`) and logs one line when it finishes: method, path **without the query string**, status, time, IP. See [Logging](#logging).
3. `helmet()` security headers; `cors()` restricted to the origin of `APP_URL` (`FRONTEND_URL` is the older name, still read).
4. **`setupGuard`** ([setup-guard.middleware.ts](../backend/src/presentation/middlewares/setup-guard.middleware.ts)) — if first-run setup isn't done, every API call except `/api/setup/*` gets `403 SETUP_REQUIRED`. Here setup is done, so it passes.
5. `express.json({ limit: '100kb' })`, `cookieParser()`.
6. **`requestContextMiddleware`** ([request-context.middleware.ts](../backend/src/presentation/middlewares/request-context.middleware.ts)) — opens a per-request scope (`AsyncLocalStorage`) holding the request id, IP and user agent. This is how the audit log knows where an action came from without every use case being handed the request. `authenticate` (below) adds who is calling.

**3 — Route middleware** ([users.routes.ts](../backend/src/presentation/routes/users.routes.ts)):

1. **`authenticate`** ([auth.middleware.ts](../backend/src/presentation/middlewares/auth.middleware.ts)) verifies the JWT, then **loads the user from the database** ([resolve-session-user.usecase.ts](../backend/src/application/use-cases/auth/resolve-session-user.usecase.ts)): the account must be active and its `tokenVersion` must match. `req.user.role` is the role **in the database now**, not the one in the token. It then records the caller (id, name, role) in the request scope, so anything audited later in this request is attributed to them.
2. **`authorize(Permission.USERS_MANAGE)`** — 403 unless the role has that permission.
3. `validate(inviteUserSchema)` — replaces `req.body` with the cleaned result: `{ email: "ana@acme.co", role: "t1_analyst" }`.

**4 — Controller** ([users.controller.ts](../backend/src/presentation/controllers/users.controller.ts)) passes the actor and the body fields one by one to the use case, then answers 201.

**5 — Use case** ([invite-user.usecase.ts](../backend/src/application/use-cases/invites/invite-user.usecase.ts)):

1. `assertPermission(actor, USERS_MANAGE)` again (defence in depth: use cases are safe to call from anywhere).
2. Refuses a taken email; creates the user as `invited` with no name and no password.
3. [`deliverInvite`](../backend/src/application/use-cases/invites/invite-delivery.ts): issues a single-use link (section 12), builds `${base_url}/accept-invite?token=…`, asks the mailer to send it.
4. Records `user.invite.create` through `AuditService` (section 14); the actor, IP, user agent and request id come from the request scope.
5. Returns the user and `{ delivered, expiresAt, link? }` — `link` only when the email wasn't delivered.

**6 — Response** (shape from [apiResponse.ts](../backend/src/presentation/http/helpers/implementation/apiResponse.ts)):

```json
{ "statusCode": 201, "data": { "user": { … }, "invite": { "delivered": false, "expiresAt": "…", "link": "https://siem.acme.local/accept-invite?token=…" } }, "message": "Invitation created", "success": true }
```

**7 — Frontend** shows [LinkDeliveryDetails](../frontend/src/components/common/LinkDeliveryDetails.tsx): "emailed" in green, or an amber notice with a **Copy** button for the link.

Errors take the path in section 11.

---

## 6. Dependency injection (Inversify)

A class asks for what it needs through its constructor; the container supplies it.

```ts
@injectable()
export class AcceptInviteUseCase implements IAcceptInviteUseCase {
  constructor(
    @inject(TYPES.AuthTokenService) private readonly tokens: IAuthTokenService, // an interface
    @inject(TYPES.UserRepository) private readonly users: IUserRepository,
    ...
  ) {}
}
```

| Piece                     | Where                                                         | Role                                                                                   |
| ------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Tokens                    | [types.ts](../backend/src/domain/constants/types.ts)          | `Symbol.for('UserRepository')` — interfaces vanish at runtime, so symbols are the keys |
| `@injectable` / `@inject` | On classes / constructor parameters                           | Mark what the container builds and what each parameter is                              |
| Bindings                  | [di/index.ts](../backend/src/infrastructure/di/index.ts)      | `bind(TYPES.UserRepository).to(TypeOrmUserRepository)`                                 |
| Container                 | [container.ts](../backend/src/infrastructure/di/container.ts) | `defaultScope: 'Singleton'`: one instance of each class                                |

Two bindings worth noticing: `TYPES.MailTransportProvider` ([mail-transport.provider.ts](../backend/src/infrastructure/services/mail-transport.provider.ts)) decides where email comes from (`SMTP_HOST` in `.env`, then enabled Settings → Email, then none), caches the SMTP client and rebuilds it when the settings are saved; with no source the email service returns `{ delivered: false }` and the copy-link fallback takes over. And the CLI commands resolve use cases (`di.issueSetupToken`, `di.createRecoveryLink`) from the same container as the HTTP server.

---

## 7. Roles and permissions

Code never compares role names. It checks **named permissions**, and one map says which role has which:

| Permission            | Code                    | admin | t2  | t1  |
| --------------------- | ----------------------- | :---: | :-: | :-: |
| View alerts           | `alerts.view`           |  ✅   | ✅  | ✅  |
| Triage alerts         | `alerts.triage`         |  ✅   | ✅  | ✅  |
| Close false positives | `alerts.close_fp`       |  ✅   | ✅  | ✅  |
| Work escalated alerts | `alerts.work_escalated` |  ✅   | ✅  | ❌  |
| Edit detection rules  | `rules.edit`            |  ✅   | ✅  | ❌  |
| Manage users          | `users.manage`          |  ✅   | ❌  | ❌  |
| Manage settings       | `settings.manage`       |  ✅   | ❌  | ❌  |
| View audit log        | `audit.view`            |  ✅   | ❌  | ❌  |
| View agents           | `agents.view`           |  ✅   | ✅  | ✅  |
| Add agents            | `agents.manage`         |  ✅   | ❌  | ❌  |

- The map: [permissions.policy.ts](../backend/src/domain/policies/permissions.policy.ts) (`ROLE_PERMISSIONS`, `hasPermission`). The unit test [permissions.policy.test.ts](../backend/tests/unit/permissions.policy.test.ts) checks it row by row against this table.
- Routes: `authorize(...permissions)` in [auth.middleware.ts](../backend/src/presentation/middlewares/auth.middleware.ts). Use cases: `assertPermission` in [access.ts](../backend/src/application/use-cases/shared/access.ts).
- The frontend receives `permissions[]` with the session and uses `can(user, permission)` ([permissions.ts](../frontend/src/features/auth/utils/permissions.ts)) to show or hide things. **The API still checks every call.**
- The alert queue (section 13.12) uses the four `alerts.*` permissions. The route checks `alerts.triage` for every change; the use case adds `alerts.close_fp` for False positive and `alerts.work_escalated` for anything on an escalated alert, so Tier 1 can read an escalated alert but not change it.
- Detection rules (section 13.13): everyone with `alerts.view` can read them. Changing one needs `rules.edit`. Creating, editing or archiving a **custom rule over the audit log** also needs `audit.view`, because its alerts tell its author which addresses did what in that log. Turning such a rule on or off, and tuning the built-in login rule, need only `rules.edit`. Testing any audit rule needs `audit.view`, built-in ones too. Only people with `rules.edit` see why a rule is failing.
- Saved hunts (section 13.16): everyone with `alerts.view` keeps their own, and only the owner can change or delete one. Someone with `rules.edit` can stop sharing a shared one. No role gives access to someone else's private hunt ([saved-hunt.policy.ts](../backend/src/domain/policies/saved-hunt.policy.ts)).

**Two rules on top of permissions** ([admin-guard.ts](../backend/src/application/use-cases/users/admin-guard.ts)):

- An admin **can't change their own role or disable themselves** (another admin must) — prevents locking yourself out mid-session.
- There is **always at least one active admin.** Every change that could remove an admin runs inside `changeWithAdminLock` ([user.repository.ts](../backend/src/infrastructure/database/repositories/user.repository.ts)): a transaction that takes a Postgres advisory lock, counts active admins under it, applies the change, and saves. Two admins demoting each other at the same instant both pass every earlier check; the lock makes them run one after the other, and the second sees one admin left and gets `409 LAST_ADMIN`.

---

## 8. Database: tables, migrations and indexes

The schema changes **only through migrations** ([migrations/](../backend/src/infrastructure/database/migrations)); `synchronize` is off. Pending migrations run before the app serves anything: in Docker a one-shot `migrate` container ([cli/migrate.ts](../backend/src/cli/migrate.ts)) applies them and the API starts only if it succeeds; `npm run dev` applies them on start. Upgrading an install is pulling the new images and restarting. `npm run migration:check` confirms the models and the migrated database match exactly.

| Migration                                                                                                                           | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Baseline](../backend/src/infrastructure/database/migrations/1793404800000-Baseline.ts)                                             | The multi-tenant schema as it was (users, companies), so history starts from a known point                                                                                                                                                                                                                                                                                                                                                                    |
| [RemoveTenancy](../backend/src/infrastructure/database/migrations/1793491200000-RemoveTenancy.ts)                                   | Deletes old accounts, drops `companies` and `users.organization_id`, replaces the role enum                                                                                                                                                                                                                                                                                                                                                                   |
| [CreateAuditLogs](../backend/src/infrastructure/database/migrations/1793577600000-CreateAuditLogs.ts)                               | The audit table and the trigger that makes it append-only                                                                                                                                                                                                                                                                                                                                                                                                     |
| [CreateSystemSettings](../backend/src/infrastructure/database/migrations/1793664000000-CreateSystemSettings.ts)                     | The single settings row                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| [CreateAuthTokens](../backend/src/infrastructure/database/migrations/1793750400000-CreateAuthTokens.ts)                             | Single-use links; makes `users.username` nullable                                                                                                                                                                                                                                                                                                                                                                                                             |
| [ExtendAuditLogs](../backend/src/infrastructure/database/migrations/1793923200000-ExtendAuditLogs.ts)                               | Audit v2: actor snapshot, category, outcome, target label, request id; new indexes                                                                                                                                                                                                                                                                                                                                                                            |
| [CreateIngestKeys](../backend/src/infrastructure/database/migrations/1794009600000-CreateIngestKeys.ts)                             | Keys for an HTTP ingest API that was later removed                                                                                                                                                                                                                                                                                                                                                                                                            |
| [DropIngestKeys](../backend/src/infrastructure/database/migrations/1794096000000-DropIngestKeys.ts)                                 | Drops `ingest_keys` again: logs only arrive through the two flows in section 18                                                                                                                                                                                                                                                                                                                                                                               |
| [CreateAgents](../backend/src/infrastructure/database/migrations/1794182400000-CreateAgents.ts)                                     | Agents as last seen in Wazuh (`groups text[]`, nullable `removed_at`, set when an admin removes the agent), upserted by `wazuh_id`                                                                                                                                                                                                                                                                                                                            |
| [CreateEmailSettings](../backend/src/infrastructure/database/migrations/1794268800000-CreateEmailSettings.ts)                       | Single-row `email_settings`: SMTP server, sender and the AES-256-GCM encrypted password                                                                                                                                                                                                                                                                                                                                                                       |
| [CreateEnrollmentLinks](../backend/src/infrastructure/database/migrations/1794355200000-CreateEnrollmentLinks.ts)                   | `pending_agents` and `enrollment_tokens`, and the `siemple_enroll` role (created `NOLOGIN`) with its grants                                                                                                                                                                                                                                                                                                                                                   |
| [AddPendingAgentVersion](../backend/src/infrastructure/database/migrations/1794441600000-AddPendingAgentVersion.ts)                 | `pending_agents.agent_version`; narrows `siemple_enroll` to the columns it reads                                                                                                                                                                                                                                                                                                                                                                              |
| [AddEnrollAttemptAudit](../backend/src/infrastructure/database/migrations/1794528000000-AddEnrollAttemptAudit.ts)                   | `enroll_record_attempt()`, the only way `siemple_enroll` writes to the audit log (section 14)                                                                                                                                                                                                                                                                                                                                                                 |
| [CreateSecurityEvents](../backend/src/infrastructure/database/migrations/1794614400000-CreateSecurityEvents.ts)                     | `security_events` (one partition per UTC day), `ingest_checkpoints`, `security_events_ensure_partition()` and the `siemple_ingest` role (`NOLOGIN`)                                                                                                                                                                                                                                                                                                           |
| [AddSecurityEventSearch](../backend/src/infrastructure/database/migrations/1794700800000-AddSecurityEventSearch.ts)                 | `pg_trgm` and the trigram index the Events search uses; an index for the MITRE filter                                                                                                                                                                                                                                                                                                                                                                         |
| [AddFimChangeIndexes](../backend/src/infrastructure/database/migrations/1794787200000-AddFimChangeIndexes.ts)                       | Two partial indexes on FIM changes (time, and the path read from the stored alert) for the File integrity page                                                                                                                                                                                                                                                                                                                                                |
| [AddFimChangeTypeIndex](../backend/src/infrastructure/database/migrations/1794873600000-AddFimChangeTypeIndex.ts)                   | A third, on change type then time, for the Added / Changed / Deleted filter                                                                                                                                                                                                                                                                                                                                                                                   |
| [CreateFimSettings](../backend/src/infrastructure/database/migrations/1794960000000-CreateFimSettings.ts)                           | Single-row `fim_settings`: the paths administrators add in Settings → File integrity                                                                                                                                                                                                                                                                                                                                                                          |
| [CreateAlerts](../backend/src/infrastructure/database/migrations/1795046400000-CreateAlerts.ts)                                     | The alert queue: `alerts`, `alert_events`, append-only `alert_notes`, single-row `alert_settings`, the `alert_notifications` outbox and `alert_checkpoints` (started at the newest event, so no backfill); an index on `audit_logs (target_type, target_id, occurred_at DESC)` for an alert's history                                                                                                                                                         |
| [AddAlertNotifySeverity](../backend/src/infrastructure/database/migrations/1795132800000-AddAlertNotifySeverity.ts)                 | `alert_settings.notify_min_severity`: the lowest severity announced (default `high`)                                                                                                                                                                                                                                                                                                                                                                          |
| [AddAlertNotificationFailedAt](../backend/src/infrastructure/database/migrations/1795218000000-AddAlertNotificationFailedAt.ts)     | Adds `alert_notifications.failed_at` (when delivery gave up; null on older rows, which fall back to `created_at`), a partial index on failed rows and an index on `created_at` for the delivery status                                                                                                                                                                                                                                                        |
| [AddAlertLifecycleNotifications](../backend/src/infrastructure/database/migrations/1795304400000-AddAlertLifecycleNotifications.ts) | Adds `alert_notifications.event` (`created`, `escalated`, `assigned`, `reopened`, `closed`; existing rows are `created`) and `context` (who did it, copied when queued), and `alert_settings.notify_events` (default `escalated` and `reopened`). It also replaces the failed-rows index with a plain partial index on `created_at`, because the earlier one ordered by an expression that the model can't declare and `migration:check` reported it as drift |
| [AddAlertTelegramBotUsername](../backend/src/infrastructure/database/migrations/1795390800000-AddAlertTelegramBotUsername.ts)       | Adds `alert_settings.telegram_bot_username`: the bot a token belongs to, learned from Telegram when the token is saved. Null for older tokens, or when Telegram could not be reached                                                                                                                                                                                                                                                                          |
| [CreateAlertChannelChecks](../backend/src/infrastructure/database/migrations/1795477200000-CreateAlertChannelChecks.ts)             | Creates `alert_channel_checks`: one row per test notification and channel, with the result and the scrubbed error, so the delivery status can see a failing channel work again                                                                                                                                                                                                                                                                                |
| [CreateAlertChannelState](../backend/src/infrastructure/database/migrations/1795563600000-CreateAlertChannelState.ts)               | Creates `alert_channel_state` (a channel reported as not delivering, with whether its notice was sent) and adds `alert_settings.notify_channel_failures` (default on)                                                                                                                                                                                                                                                                                         |
| [AddAlertDigestSettings](../backend/src/infrastructure/database/migrations/1795650000000-AddAlertDigestSettings.ts)                 | Adds `alert_settings.notify_digest` (default on) and `digest_threshold` (2 to 50, default 5)                                                                                                                                                                                                                                                                                                                                                                  |
| [PrepareRuleAlerts](../backend/src/infrastructure/database/migrations/1795736400000-PrepareRuleAlerts.ts)                           | Lets `alerts` hold alerts of SIEMple's own rules: adds `group_key` and `rule_name`, and allows no Wazuh level or event for them. `alert_events` gets a `source`, so an event can be in one Wazuh alert and also in rule alerts                                                                                                                                                                                                                                |
| [CreateDetectionRules](../backend/src/infrastructure/database/migrations/1795822800000-CreateDetectionRules.ts)                     | Creates `detection_rules` with four built-in rules, each starting at the newest row so history raises nothing, and the foreign key from `alerts.rule_ref`                                                                                                                                                                                                                                                                                                     |
| [CreateScaScores](../backend/src/infrastructure/database/migrations/1795909200000-CreateScaScores.ts)                               | Creates `sca_scores`: each agent's SCA result per policy and scan                                                                                                                                                                                                                                                                                                                                                                                             |
| [CreateSavedHunts](../backend/src/infrastructure/database/migrations/1795995600000-CreateSavedHunts.ts)                             | Creates `saved_hunts`: hunts people keep under a name, private or shared                                                                                                                                                                                                                                                                                                                                                                                      |

Every migration has a working `down`. `RemoveTenancy.down` is lossy by nature (deleted companies can't come back). `PrepareRuleAlerts.down` and `CreateDetectionRules.down` refuse while alerts from SIEMple rules exist, and the second also while custom rules exist: the older version can't store them, so going back means restoring the backup.

### `users` — [user.model.ts](../backend/src/infrastructure/database/models/user.model.ts)

| Column                                                                               | Meaning                                                              |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `id` uuid PK                                                                         |                                                                      |
| `email` unique                                                                       | Always lowercase                                                     |
| `username` nullable                                                                  | Null until an invited person accepts and chooses a name              |
| `password_hash` nullable                                                             | bcrypt; null until the invitation is accepted                        |
| `role` enum                                                                          | `admin` / `t2_analyst` / `t1_analyst`                                |
| `status` enum                                                                        | `invited` → `active`; `disabled`                                     |
| `token_version`                                                                      | Moves on password change, email change, disable — ends every session |
| `failed_login_attempts`, `locked_until`                                              | Sign-in lockout                                                      |
| `last_login_at`, `last_login_ip`, `password_changed_at`, `invited_by_id`, timestamps |                                                                      |

### `system_settings` — [system-settings.model.ts](../backend/src/infrastructure/database/models/system-settings.model.ts)

Exactly one row (`CHECK (id = 1)`), inserted by its migration so setup can always lock it.

| Column                                       | Meaning                                                               |
| -------------------------------------------- | --------------------------------------------------------------------- |
| `setup_completed`                            | One-way switch                                                        |
| `setup_token_hash`, `setup_token_expires_at` | SHA-256 of the live setup token and its expiry; both cleared by setup |
| `org_name`, `base_url`, `timezone`           | Entered at setup; `base_url` starts every emailed link                |

### `auth_tokens` — [auth-token.model.ts](../backend/src/infrastructure/database/models/auth-token.model.ts)

| Column                                 | Meaning                                                      |
| -------------------------------------- | ------------------------------------------------------------ |
| `user_id` → users, `ON DELETE CASCADE` | Revoking an invite deletes the user and their links together |
| `type` enum                            | `invite` (48 h) or `reset` (30 min)                          |
| `token_hash` **unique**                | SHA-256 of the link's token; lookups go through this index   |
| `expires_at`, `used_at`                | A link is usable while unused and unexpired                  |
| `created_by`                           | The admin who issued it; null for self-service               |

Index `(user_id, type)` serves "delete this user's earlier unused links".

### `audit_logs` — [audit-log.model.ts](../backend/src/infrastructure/database/models/audit-log.model.ts)

| Column                                     | Meaning                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `id` uuid PK                               | Assigned by the database                                                                 |
| `occurred_at` timestamptz                  | Set by the database (`clock_timestamp()`), microsecond precision; the app never sends it |
| `actor_id`, `actor_username`, `actor_role` | Who did it, **copied at write time** so the row stays readable after a rename or removal |
| `action`                                   | Dot notation, e.g. `auth.login.failure`                                                  |
| `category`                                 | `auth`, `user`, `system`, `agent`, `rule`, `alert` (`CHECK`); derived from the action    |
| `outcome`                                  | `success`, `failure`, `denied` (`CHECK`)                                                 |
| `target_type`, `target_id`, `target_label` | What it was done to; the label (usually an email) is also copied at write time           |
| `ip_address`, `user_agent`, `request_id`   | From the request; the id matches the `X-Request-Id` in the server log                    |
| `metadata` jsonb                           | Details, including before/after; secrets redacted before the insert                      |

Indexes: `(occurred_at DESC, id DESC)` serves the newest-first, keyset-paged list; `(actor_id, occurred_at DESC)` serves "this person's activity"; plus `action` and `category`. **No foreign key** to users, so history outlives accounts. A trigger rejects `UPDATE`, `DELETE` and `TRUNCATE` (section 14).

### `pending_agents` and `enrollment_tokens` — [pending-agent.model.ts](../backend/src/infrastructure/database/models/pending-agent.model.ts), [enrollment-token.model.ts](../backend/src/infrastructure/database/models/enrollment-token.model.ts)

An agent registered in Wazuh ahead of time, and its one-time link (section 13.8).

| Column                                                                   | Meaning                                                                                                |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `pending_agents.name`, `group_name`, `os`, `arch`                        | What the admin chose; `arch` is null for Windows                                                       |
| `pending_agents.wazuh_agent_id` (unique), `agent_version`                | The Wazuh registration, and the agent version resolved from the manager when the link was made         |
| `pending_agents.agent_key_ciphertext`, `_iv`, `_auth_tag`, `key_version` | The agent's Wazuh key, AES-256-GCM with `ENROLL_KEY_SECRET`; the AAD is `agent-key:<pending agent id>` |
| `pending_agents.status`, `connected_at`                                  | `pending`, `connected` or `expired` (`CHECK`); set only by the sync job                                |
| `enrollment_tokens.pending_agent_id` (unique, `ON DELETE CASCADE`)       | One link per agent; revoking, replacing or removing the agent deletes its link                         |
| `enrollment_tokens.token_hash` (unique), `expires_at`, `used_at`         | SHA-256 of the token (never the token), 24-hour expiry, and when the script was downloaded             |

**`siemple_enroll`** is the role the enrollment service connects as. The migration creates it `NOLOGIN`; the migrate step sets its password from `ENROLL_DB_PASSWORD` after migrations ([enroll-role.ts](../backend/src/infrastructure/database/enroll-role.ts)), and turns login off again if that setting is removed. Its grants are exactly: `SELECT` on `enrollment_tokens`; `SELECT` on ten `pending_agents` columns (not `group_name`, `wazuh_agent_id` or the timestamps); `UPDATE (used_at)` on `enrollment_tokens`; and `EXECUTE` on `enroll_record_attempt()`. No `INSERT` anywhere, nothing on any other table.

### `security_events` and `ingest_checkpoints` — no TypeORM model; raw SQL in [security-event.repository.ts](../backend/src/infrastructure/database/repositories/security-event.repository.ts) and [event-sink.ts](../backend/src/ingest/event-sink.ts)

Agent events: the Wazuh alerts the ingest service stores (section 13.10).

| Column                                                                       | Meaning                                                                                                                |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `id` (bigserial), `event_time`                                               | Primary key together, as Postgres requires the partition key in it. The API sends `id` as a string                     |
| `alert_id` + `event_time` (unique)                                           | Wazuh's alert id; a re-read alert has the same id and time, so it is skipped                                           |
| `rule_id`, `rule_level` (0–16, `CHECK`), `rule_description`, `rule_groups[]` | The Wazuh rule. The description can be missing (rule 11)                                                               |
| `mitre_ids[]`, `mitre_tactics[]`                                             | MITRE ATT&CK techniques and tactics, when the rule has them                                                            |
| `agent_id`, `agent_name`, `agent_ip`, `manager_name`, `decoder`, `location`  | Where it came from; `agent_ip` can be missing and changes when an agent reconnects                                     |
| `src_ip`, `src_user`, `dst_user`                                             | From the alert's `data`, when the decoder extracted them; for Windows events from `data.win.eventdata` (section 13.10) |
| `event` (jsonb), `received_at`                                               | The whole alert as Wazuh wrote it (NUL characters replaced), and when SIEMple stored it                                |

**Partitions.** One per UTC day, named `security_events_pYYYYMMDD`, with no default partition: an event for a day without one fails loudly instead of landing somewhere it would block that day's partition later. The API's hourly job ([event-partition.job.ts](../backend/src/infrastructure/jobs/event-partition.job.ts)) creates today and the next two days and drops days wholly older than `EVENTS_RETENTION_DAYS` (default 90): dropping a partition is instant, deleting millions of rows is not. The ingest service creates a missing day itself through `security_events_ensure_partition(day)`, which runs as the owner and refuses days more than a week ahead or ten years back.

**Time ranges.** Events, file changes and alerts carry the Wazuh manager's time. So a range without `to` has no end ([time-range.ts](../backend/src/application/use-cases/shared/time-range.ts)): ending it at the API's or the analyst's clock would hide the newest rows whenever that clock is behind the manager's. The pages send no `to` unless you choose one. `from` still comes from the analyst's computer, so the 90-day limit allows an extra hour when there is no `to`.

**Indexes.** `(event_time DESC, id DESC)` for the newest-first list and its cursor; `(agent_id, event_time)`, `(rule_level, event_time)`, `(rule_id, event_time)`; GIN on `rule_groups` and `mitre_ids`; and a trigram GIN on the searchable text (description, agent, users, source IP and the raw log line), whose expression must match the query's exactly (a test checks both the text and that the plan uses it).

**Size and speed** (measured on Docker Desktop with 1.2 million events over 30 days): about 2.2 KB per event on disk with all indexes; every list, filter and 30-day search answered in 3–30 ms; one event by id in under 15 ms.

**File integrity changes** are the rows whose `rule_groups` include `syscheck` (section 13.11). They have no column of their own: the path and change type are read from the stored alert, so FIM alerts stored before these indexes existed are covered. Three partial indexes (`WHERE rule_groups @> ARRAY['syscheck']::text[]`) serve the File integrity page ([AddFimChangeIndexes](../backend/src/infrastructure/database/migrations/1794787200000-AddFimChangeIndexes.ts), [AddFimChangeTypeIndex](../backend/src/infrastructure/database/migrations/1794873600000-AddFimChangeTypeIndex.ts)): `(event_time DESC, id DESC)` for the list, `(path text_pattern_ops, event_time DESC)` for an exact path or a folder prefix, and `(change type, event_time DESC, id DESC)` for Added / Changed / Deleted. Queries must repeat the predicate and expressions exactly; a test compares them and checks the plans.

Postgres ignores the statistics of partial indexes, so it always guesses that a path or a change type matches few rows. That's right for `/etc/ssh/` and wrong for `/etc/`, where it would read every change and sort them (0.7 s with 200,000). [fim-change.repository.ts](../backend/src/infrastructure/database/repositories/fim-change.repository.ts) therefore looks at the newest 5,000 changes matching the other filters first: if a page of them is in the folder, it walks the time index newest first, which is then sure to stop within those rows; otherwise it uses the path index. The change-type index is only offered to Postgres when the path filter isn't the selective one. An index is hidden from a query by writing `(expression || '')` ([fim-change.query.ts](../backend/src/infrastructure/database/queries/fim-change.query.ts)).

Measured with 1.2 million events, 200,000 of them FIM changes from 50 agents over 30 days: the three FIM indexes take 32 MB; every list, filter, folder, change type and cursor page answered in 3–37 ms, the folder ones (with the 5,000-row look) in 27–37 ms; one change by id in 4 ms.

`ingest_checkpoints` has one row (`source = 'wazuh-alerts'`): the dated alerts file and byte offset read so far, written in the same transaction as the events.

### `fim_settings` — [fim-settings.model.ts](../backend/src/infrastructure/database/models/fim-settings.model.ts)

Exactly one row (`CHECK (id = 1)`), inserted empty by its migration, so the baseline job always has something to read (section 13.11).

| Column                   | Meaning                                                                                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `extras` (jsonb)         | `{ linux: { watch, ignore }, windows: { watch, ignore } }`, each a list of paths. [fim-settings.mapper.ts](../backend/src/infrastructure/database/mappers/fim-settings.mapper.ts) accepts nothing else |
| `version` (≥ 0)          | Moves on each save. A save names the version it started from and is refused with 409 when another admin saved first (one conditional `UPDATE … RETURNING`)                                             |
| `updated_by`, timestamps | The admin who saved last (`ON DELETE SET NULL`)                                                                                                                                                        |

**`siemple_ingest`** is the role the ingest service connects as, set up like `siemple_enroll` (password from `INGEST_DB_PASSWORD`, [ingest-role.ts](../backend/src/infrastructure/database/ingest-role.ts), shared with the enroll role through [service-role.ts](../backend/src/infrastructure/database/service-role.ts)). Its grants are exactly: `INSERT` on `security_events` and `USAGE` on its id sequence; `SELECT`, `INSERT`, `UPDATE` on `ingest_checkpoints`; `EXECUTE` on `security_events_ensure_partition()`. It can't read, change or delete events, or drop partitions, so a compromised ingest container could neither read past events nor erase them. It inserts with a bare `ON CONFLICT DO NOTHING`: naming the conflict columns would need `SELECT` on them.

### Alert tables — [alert.model.ts](../backend/src/infrastructure/database/models/alert.model.ts) and its neighbours; `alert_events` and `alert_checkpoints` raw SQL only

The alert queue (section 13.12). All created by [CreateAlerts](../backend/src/infrastructure/database/migrations/1795046400000-CreateAlerts.ts).

| Table                  | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `alerts`               | One row per group of events: `source` (`wazuh`, or `rule` for SIEMple's own rules, which must then set `rule_ref` (a foreign key to `detection_rules`), `rule_name` and `group_key`, what the rule grouped on), the rule, `severity`, the agent, `mitre_ids[]`, `count`, `first_seen` / `last_seen`, the newest event (`last_event_id`, `last_event_time`; these and `rule_level` may be null for `rule` alerts only), `status`, `assignee_id` (`ON DELETE SET NULL`), `escalated`, `notified_at` and `version`. `CHECK`s keep status, severity and source to their values |
| `alert_events`         | Which events make up an alert: `(alert_id, event_time, event_id)`, with a `source` like the alert's. Unique on `(event_time, event_id) WHERE source = 'wazuh'`, so an event belongs to at most one Wazuh alert, and can also be in alerts of SIEMple rules. No foreign key to `security_events`, which would block dropping a day's partition; the hourly partition job deletes links older than `EVENTS_RETENTION_DAYS` (by the plain index on `(event_time, event_id)`), and a link whose event is gone shows as expired                                                 |
| `alert_notes`          | Analysts' notes, 1–4000 characters, with the author's name copied at write time. A trigger rejects `UPDATE`, `DELETE` and `TRUNCATE`, as on `audit_logs`                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `alert_settings`       | Exactly one row: `min_level` (3–16, default 10), `group_window_minutes` (default 15), `notify_cooldown_minutes` (default 30), `notify_min_severity` (default `high`), the email switch and recipients, the Telegram switch, chat id and the bot token encrypted with AES-256-GCM (`SETTINGS_ENCRYPTION_KEY`, AAD `alert-settings:telegram-token`), the bot's username, `version` and `updated_by`                                                                                                                                                                          |
| `alert_notifications`  | The outbox: one row per alert and channel, `pending` / `sent` / `failed`, `attempts`, `next_attempt_at`, `event`, `context`, `last_error` (scrubbed, at most 500 characters, never the token), `failed_at`                                                                                                                                                                                                                                                                                                                                                                 |
| `alert_channel_checks` | One row per test notification and channel: `ok`, `error` (scrubbed, never the token) and `checked_at`. The delivery status reads the newest per channel; the daily cleanup removes rows older than `ALERT_NOTIFICATION_RETENTION_DAYS`                                                                                                                                                                                                                                                                                                                                     |
| `alert_channel_state`  | A row exists only while a channel is reported as not delivering: `channel`, `failing_since` and `notice_sent_at` (null until the other channel has carried the notice). It makes one break one notice, across restarts and replicas                                                                                                                                                                                                                                                                                                                                        |
| `alert_checkpoints`    | The creation job's cursor: the highest `security_events.id` it has read                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**Indexes on `alerts`**, each for one query: open alerts newest first `(last_seen DESC, id DESC) WHERE status IN (open)` (the default queue); `(status, last_seen DESC, id DESC)` for one status, whose closed history grows without bound; `(severity, last_seen DESC)` for the severity filter and the KPI counts; `(assignee_id, last_seen DESC)` for Assigned to me; `(agent_id, last_seen DESC)`; `(source, rule_id, agent_id, last_seen DESC) WHERE status IN (open)` for the job's grouping lookup; and `(source, rule_id, agent_id, notified_at DESC)` for the cooldown. `alert_notifications` has a partial index on `next_attempt_at WHERE status = 'pending'`. EXPLAIN tests check that the queue, the creation read and the grouping lookup use theirs. For `rule` alerts: `(rule_ref, group_key, last_seen DESC)`, closed ones included, which the filter by rule uses too (it then sorts: 62 ms for a rule with 100,000 alerts), and `(rule_ref, group_key, notified_at DESC)` for their cooldown.

**`version` moves only with workflow fields** (status, assignee, escalated). The job updates `count` and `last_seen` constantly during a brute force; if that moved `version`, analysts would get a 409 on every click.

### `detection_rules` — [detection-rule.model.ts](../backend/src/infrastructure/database/models/detection-rule.model.ts)

SIEMple's own rules (section 13.13), created by [CreateDetectionRules](../backend/src/infrastructure/database/migrations/1795822800000-CreateDetectionRules.ts). Rows are archived, never deleted, so an alert always finds the rule that raised it.

| Column                                                  | Notes                                                                             |
| ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `name`, `description`                                   | The name is unique among rules that aren't archived                               |
| `type`                                                  | `match` (every event) or `threshold` (a count within a time)                      |
| `source`                                                | `events` (`security_events`) or `audit` (`audit_logs`)                            |
| `conditions` (jsonb)                                    | 1 to 5 of `{ field, op, value }`; all must match                                  |
| `group_by`                                              | `src_ip`, `src_user`, `dst_user` or `agent_id` for events; `ip_address` for audit |
| `threshold_count`, `window_minutes`                     | 2 to 1000 within 1 to 1440 minutes; both null for a match rule                    |
| `severity`, `mitre_ids[]`                               | Copied to each alert it raises                                                    |
| `enabled`, `builtin`, `archived_at`                     | A `CHECK` keeps archived rules off, and built-in ones from being archived         |
| `version`                                               | Moves with every change a person makes, not with the engine's writes              |
| `last_event_id`, or `last_audit_at` and `last_audit_id` | The rule's own cursor: what it has read. Never returned by the API                |
| `last_fired_at`, `last_error`                           | When it last raised an alert; why it is failing, or null                          |
| `created_by`, `updated_by`                              | `ON DELETE SET NULL`; null for built-in rules nobody changed                      |

### `saved_hunts` — [saved-hunt.model.ts](../backend/src/infrastructure/database/models/saved-hunt.model.ts)

A hunt someone keeps under a name (section 13.16): the question, never its results.

| Column               | Notes                                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `owner_id`           | Who saved it. The database refuses to delete a user who has hunts, which would remove them without an audit entry; users are only ever disabled |
| `name`               | 1 to 120 characters, unique per owner                                                                                                           |
| `conditions` (jsonb) | 1 to 5 of `{ field, op, value }`, as in a rule on events                                                                                        |
| `q`                  | The text, or null                                                                                                                               |
| `range`              | `1h`, `24h`, `7d` or `30d`, counted back from when it is opened                                                                                 |
| `shared`             | False: only its owner sees it. True: everyone does                                                                                              |

### `sca_scores` — [sca-score.model.ts](../backend/src/infrastructure/database/models/sca-score.model.ts)

Every agent's SCA results, copied from Wazuh every 15 minutes (section 13.9, item 8) so the dashboard needn't ask Wazuh once per agent. One row per agent, policy and scan: a new scan adds a row, and seeing the same scan again only refreshes it.

| Column                                        | Notes                                                                                                                            |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `agent_id`, `policy_id`, `last_scan_at`       | The primary key. `last_scan_at` is when the agent's scan ended. No foreign key: the `agents` table isn't kept in sync with Wazuh |
| `policy_name`                                 | As Wazuh gives it                                                                                                                |
| `passed`, `failed`, `not_applicable`, `total` | Counts of checks, 0 or more                                                                                                      |
| `score`                                       | 0 to 100 as Wazuh gives it, which cuts decimals off (112 of 226 is 49). Null when no check passed or failed                      |
| `checked_at`                                  | When SIEMple last saw this result                                                                                                |

**Current policies.** All of an agent's policies are saved in one statement with the same `checked_at`, so its current ones are the rows with its newest `checked_at`. An agent that was removed, or has no policies any more, gets no new rows and its old ones look current: a reader must ignore an agent whose newest `checked_at` is old.

**Cleanup.** Once a day the API removes rows whose `checked_at` is older than `SCA_SCORE_RETENTION_DAYS` (365 by default, 30 to 3650; [purge-sca-scores.usecase.ts](../backend/src/application/use-cases/agents/purge-sca-scores.usecase.ts)). Not by scan date: Wazuh keeps the last result of a machine that is off, however old, so the sync would save it again every 15 minutes. A removed agent's rows stop being refreshed and age out. There is no index on `checked_at`: reading a year of scans of 500 agents (365,000 rows, 67 MB) takes about 30 ms once a day, and an index would have to be updated for every agent every 15 minutes.

---

## 9. Redis / cache keys

Short-lived session data stays in Redis ([cache.service.interface.ts](../backend/src/application/interfaces/services/cache.service.interface.ts)); everything that must survive a restart (links, settings, audit) is in Postgres.

| Key                                                                                   | Lifetime | Purpose                                                                                   |
| ------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------- |
| `refresh:<sha256(token)>`                                                             | 7 days   | One refresh token (only its hash)                                                         |
| `refresh-used:<sha256(token)>`                                                        | 7 days   | Marks a token as spent; claimed atomically                                                |
| `refresh-family:<familyId>`                                                           | 7 days   | One login's chain of tokens; deleting it ends that session                                |
| `verify:email-change:<userId>`                                                        | 10 min   | Code that confirms a new email address                                                    |
| `wazuh:api-token`                                                                     | 14 min   | The Wazuh API token (Wazuh issues them for 15 minutes)                                    |
| `lock:pending-agent-sync`                                                             | 14 s     | Lets one API replica run each pending-agent sync tick                                     |
| `lock:event-partitions`                                                               | 55 min   | One replica maintains the event partitions each hour                                      |
| `lock:collection-baseline`                                                            | 50 s     | One replica checks the agents' baseline (log collection and file watching) each run       |
| `lock:alert-creation`                                                                 | 4 s      | One replica turns new events into alerts each tick                                        |
| `lock:alert-notifications`                                                            | 9 s      | One replica sends queued alert notifications each tick                                    |
| `lock:alert-notification-cleanup`                                                     | 23 h     | One replica removes old sent and failed alert notifications each day                      |
| `lock:channel-health`                                                                 | 55 s     | One replica checks channel health each minute                                             |
| `lock:sca-score-sync`                                                                 | 14 min   | One replica saves the agents' SCA scores every 15 minutes                                 |
| `lock:sca-score-cleanup`                                                              | 23 h     | One replica removes old SCA scores each day                                               |
| `wazuh:technique-rules`                                                               | 10 min   | Level and MITRE techniques of Wazuh's rules, for the MITRE page (never an error)          |
| `agent-inventory:<id>:<section>[:<page>]`                                             | 60 s     | One answer from Wazuh's inventory for the agent detail page (never an error)              |
| `agent-inventory:<id>:fim:<marker>:<part>`                                            | 60 s     | One page of the agent's monitored files (the last scan is never cached)                   |
| `agent-inventory:<id>:fim-scan-marker`                                                | 60 s     | Set by Scan now; part of the file keys, so the list after a scan is fresh                 |
| `agent-inventory:<id>:sca:policies`                                                   | 60 s     | The agent's SCA policies; also how a checks page tells a missing policy from an empty one |
| `agent-inventory:<id>:sca:checks:<policy>:<limit>:<offset>:<result>:<search>[:id<n>]` | 60 s     | One page of a policy's checks. No scan marker: SCA has no Scan now                        |
| `agent-overview:event-counts`                                                         | 60 s     | Events per agent in the last 24 hours, for the agent overview                             |

If Redis is unreachable, the cache silently uses memory and the terminal says so; sessions are then lost on restart.

---

## 10. Constants and configuration

| Constant                  | Value                               | Where                                                                                           |
| ------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| `PASSWORD_MIN_LENGTH`     | 12 (every role)                     | [credentials.policy.ts](../backend/src/domain/policies/credentials.policy.ts)                   |
| `PASSWORD_MAX_BYTES`      | 72 (bcrypt ignores the rest)        | same                                                                                            |
| `BCRYPT_COST`             | 12                                  | [security.ts](../backend/src/domain/constants/security.ts)                                      |
| `LOGIN_LOCKOUT`           | 5 wrong passwords → 15-minute pause | same                                                                                            |
| `SETUP_TOKEN_TTL_HOURS`   | 24                                  | same                                                                                            |
| `INVITE_TOKEN_TTL_HOURS`  | 48                                  | same                                                                                            |
| `RESET_TOKEN_TTL_MINUTES` | 30                                  | same                                                                                            |
| Access token              | 15 minutes, HS256                   | [jwt-token.service.ts](../backend/src/infrastructure/services/jwt-token.service.ts)             |
| Refresh token             | 7 days, rotated on every use        | [refresh-session.service.ts](../backend/src/infrastructure/services/refresh-session.service.ts) |

Environment variables are documented in [backend/.env.example](../backend/.env.example) and validated by [env.config.ts](../backend/src/config/env.config.ts). Required: `DATABASE_URL`, `JWT_SECRET` (≥ 32 chars), `REDIS_URL`. Optional: `PORT`, `NODE_ENV`, `APP_URL` (the address people open; decides the CORS origin and, when it starts with `https://`, Secure cookies; falls back to the older `FRONTEND_URL`), `LOG_LEVEL`, `TRUST_PROXY`, `SMTP_*`, `SETTINGS_ENCRYPTION_KEY` (32 bytes of base64; encrypts the SMTP password saved in Settings → Email, and a malformed one stops startup). A Docker install sets these from the root [.env.example](../.env.example) instead, through [docker-compose.yml](../docker-compose.yml) (section 18). The old Gmail variables `OTP_EMAIL` / `OTP_PASSWORD` are gone; use `SMTP_*` with `smtp.gmail.com`.

---

## 11. Validation and errors

**Validation.** [validate.middleware.ts](../backend/src/presentation/middlewares/validate.middleware.ts) replaces `req.body` with the Zod-parsed result: strings trimmed, emails lowercased, unknown keys dropped (so a body can't smuggle `role` or `actor` into a use case). Shared fields live in [common.schema.ts](../backend/src/presentation/validators/common.schema.ts): `emailField`, `newPasswordField`, `personNameField`, `linkTokenField`. Route IDs must be UUIDs (`idParamFrom`).

**Errors.** Everything ends in [errorHandler.ts](../backend/src/presentation/middlewares/errorHandler.ts):

| Error                         | Response                                                                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Invalid JSON / body too large | 400 / 413                                                                                                                         |
| `ZodError`                    | 400 with a message per field                                                                                                      |
| `AppError`                    | Status from `statusByCode`, **plus `code`** (e.g. `SETUP_REQUIRED`, `LAST_ADMIN`) so the frontend can react without matching text |
| `DomainError`                 | 422                                                                                                                               |
| Postgres `22P02` / `23505`    | 400 bad ID / 409 duplicate                                                                                                        |
| Anything else                 | 500, details logged, never sent                                                                                                   |

---

## 12. Security model

### Sessions

|                    | Access token                                   | Refresh token                                            |
| ------------------ | ---------------------------------------------- | -------------------------------------------------------- |
| Format             | JWT, HS256 (pinned when signing and verifying) | 32 random bytes                                          |
| Lifetime           | 15 min                                         | 7 days, rotated on every use                             |
| Lives in           | JavaScript memory only                         | httpOnly, `SameSite=strict` cookie scoped to `/api/auth` |
| Stored server-side | No                                             | Only its SHA-256 hash                                    |

- **Every request re-checks the user** ([resolve-session-user.usecase.ts](../backend/src/application/use-cases/auth/resolve-session-user.usecase.ts)): active status and matching `tokenVersion`, with the role read from the database. A disabled user, a changed password or a demotion takes effect on the **next request**, not when the token expires.
- **Refresh rotation and theft detection:** each refresh atomically claims the old token; a reuse more than 10 s later means it was stolen, and the whole session family is revoked.

### Single-use links (setup, invite, reset)

All built from [opaque-token.service.ts](../backend/src/infrastructure/services/opaque-token.service.ts): **32 random bytes**, handed out once, **stored only as a SHA-256 hash**. A fast hash is enough because 256 random bits can't be guessed (passwords, being short, need bcrypt).

- **Single use is atomic:** [`consume`](../backend/src/infrastructure/database/repositories/auth-token.repository.ts) is `UPDATE … SET used_at = now WHERE id = $1 AND used_at IS NULL AND expires_at > now`. Postgres locks the row for the update, so of two simultaneous submissions exactly one changes a row.
- **Only the newest link works:** issuing one deletes the user's earlier unused links of that type in the same transaction.
- **Setup token check** uses `timingSafeEqual`; invite and reset tokens are found by hash through a unique index.

### Passwords

- bcrypt cost 12. Older hashes are **upgraded at the next successful sign-in** without bumping `tokenVersion` (same password, so nobody is signed out).
- Minimum 12 characters, maximum 72 bytes.
- **No account enumeration:** unknown, never-activated and locked accounts get the same "invalid email or password" and take the same time (a dummy bcrypt check). "Forgot password" answers identically for every email, and issues and sends the link in the background so response time reveals nothing either.
- Lockout after 5 wrong passwords; a password reset lifts it.

### First-run setup

Only someone who can read the server's log has the setup token. Completing setup happens **in one transaction holding `SELECT … FOR UPDATE` on the settings row**: it re-checks `setup_completed` and the token, creates the admin, closes setup and clears the token. A second simultaneous request waits for the lock, then sees setup done. Failed attempts: 5 per IP per 15 minutes, audited.

### Enrollment links

- **No shared secret travels.** The API pre-registers the agent in Wazuh and keeps its key encrypted; the person installing gets a one-time link, never the enrollment password. The script writes the key straight into `client.keys` (never onto a command line) and turns authd enrollment off.
- **Tokens:** 32 random bytes, only their SHA-256 stored, sent only in the URL path, valid 24 hours; the script can be taken once (an atomic `UPDATE … RETURNING`). Unknown, expired, revoked and used links all get one byte-identical 404.
- **A separate service with least privilege:** `enroll` runs its own process and image as uid 10001, connects as `siemple_enroll` (section 8), reaches only Postgres (internal `enroll-db` network), holds none of the API's secrets, and never talks to Wazuh. Its TLS key is readable by that uid alone.
- **Its own TLS on 8443:** a self-signed certificate from the installer; the page's one-liners pin it (curl's `--pinnedpubkey`, a PowerShell certificate-hash check), and browsers warn, which the dashboard explains with the fingerprint.
- **Headers on every response:** CSP `default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, `nosniff`, `Cache-Control: no-store`; no inline script or style.
- **Per-IP budgets** (in memory): `/status` 30 a minute, page and assets 120 per 5 minutes, script 10 per 15 minutes (`ENROLL_RATE_LIMIT_*`). No `RateLimit-*` headers, which would tell the 404s apart. On Docker Desktop all clients share one address; the service warns once (INSTALL.md, "Docker Desktop and client IPs").

### Other protections

`helmet` headers · CORS limited to the `APP_URL` origin · per-IP rate limits on every unauthenticated route · route IDs must be UUIDs · permissions checked at the route **and** in the use case · `TRUST_PROXY` so IPs aren't the proxy's · client-supplied `X-Forwarded-For` is never trusted directly.

---

## 13. Features and flows

### 13.1 First-run setup

1. On start, [server.ts](../backend/src/server.ts) calls `IssueSetupTokenUseCase`. If setup isn't done and there's no live token, it prints a banner with a new token (valid 24 h). A restart within that window reuses the token instead of silently invalidating it.
2. Any page redirects to `/setup` ([Setup.tsx](../frontend/src/features/auth/components/Setup.tsx)) because the API answers `SETUP_REQUIRED`.
3. Step 1 `POST /api/setup/verify-token`; step 2 `POST /api/setup/complete` with the admin's name, email, password and the organization's name, address and time zone. The admin is signed in.
4. From then on `/api/setup/*` answers 404, and `npm run setup-token` refuses.

### 13.2 Invitations

- **Invite** `POST /api/users/invites` → user `invited`, 48-hour link, emailed or returned (section 5).
- **List** `GET /api/users/invites` — pending invitations and whether each link has expired.
- **Resend** `POST /api/users/:id/invite/resend` — new link, old one dead. Confirmed in the UI.
- **Revoke** `DELETE /api/users/:id/invite` — `DELETE … WHERE id = $1 AND status = 'invited'` in one statement, so an invite accepted a moment earlier is never deleted. The email can be invited again.
- **Accept** `/accept-invite?token=…` ([AcceptInvite.tsx](../frontend/src/features/auth/components/AcceptInvite.tsx)) → `GET /api/auth/invite` shows who it's for → `POST /api/auth/invite/accept` with name and password → active and signed in.

### 13.3 Sign in, stay signed in, sign out

`POST /api/auth/login` → session; page reloads trade the refresh cookie for a new access token (`POST /api/auth/refresh`); `POST /api/auth/logout` ends the session family. All three are audited.

Someone who opens a link while signed out, or whose session ran out, returns to the full link after signing in, filters included. After **Sign out** the next sign-in starts on the home page instead, because it may be another person.

### 13.4 Roles and account status

User management ([UserManagement.tsx](../frontend/src/pages/settings/UserManagement.tsx)): pencil → change role (`PATCH /api/users/:id/role`), ban / check → disable / enable (`POST /api/users/:id/disable|enable`). Your own row's buttons are disabled. Disabling ends every session at once; enabling restores sign-in with the old password (or back to `invited` for someone who never accepted).

### 13.5 Forgot password and reset links

- **Forgot password** ([ForgotPassword.tsx](../frontend/src/features/auth/components/ForgotPassword.tsx)) `POST /api/auth/password-reset/request` → same answer always; a 30-minute link is emailed only if the account is active **and** email is configured.
- **Admin-issued** `POST /api/users/:id/password-reset` (key button) → emailed to the user if possible, otherwise returned to the admin to pass on. The admin never sees or sets the password.
- **Reset** `/reset-password?token=…` ([ResetPassword.tsx](../frontend/src/features/auth/components/ResetPassword.tsx)) → `GET /api/auth/password-reset` shows the account → `POST /api/auth/password-reset` sets the password, signs out everywhere, clears lockout → back to sign-in.

### 13.6 Change password, change email, profile

- **Change password** (Profile → Security): current password + new password (`POST /api/auth/password`). Works without email. Other devices are signed out; this one gets fresh tokens.
- **Change email** (users with `users.manage`): code to the **new** address, then confirm (`POST /api/auth/email/code`, `POST /api/auth/email`).
- **Profile** `GET /api/auth/me`, `PUT /api/auth/profile`.

### 13.7 Lockout recovery

`npm run reset-admin -- admin@acme.com` (section 18) prints a reset link for an **active admin**. No password is typed into a shell.

### 13.8 Enrollment links (Add agent → Send a link)

1. **Create** (`POST /api/agents/enrollment-links`, [create-enrollment-link.usecase.ts](../backend/src/application/use-cases/agents/create-enrollment-link.usecase.ts)): checks the name isn't pending or taken, registers the agent in Wazuh (`POST /agents`) and assigns its group, encrypts the key, stores the agent and the token's hash with the audit row in one transaction, and returns the URL once (`no-store`), with the certificate's fingerprint. If anything fails after the registration, the agent is removed from Wazuh again.
2. **The page** (enrollment service, [enroll/app.ts](../backend/src/enroll/app.ts), [page.ts](../backend/src/enroll/page.ts), [enroll-assets/](../backend/enroll-assets)): server-rendered HTML with the state in `data-` attributes, plus a CSS and a JS file. It works without JavaScript; the script adds OS detection, the switches, copy buttons and the 5-second status poll.
3. **The script** (`GET /e/:token/script`): claims the link (`used_at`), decrypts the key with the matching AAD, and builds the `.sh` or `.ps1` from the shared builder ([install-script.ts](../backend/src/shared/agent-install/install-script.ts)). A failed decrypt rolls the claim back. The script installs the package with only `WAZUH_MANAGER`, writes `<enrollment><enabled>no</enabled></enrollment>`, writes the key into `client.keys` and restarts the agent; it needs port 1514 only.
4. **The sync job** ([pending-agent-sync.job.ts](../backend/src/infrastructure/jobs/pending-agent-sync.job.ts), [sync-pending-agents.usecase.ts](../backend/src/application/use-cases/agents/sync-pending-agents.usecase.ts)) runs in the API every 15 seconds under a Redis lock, asks Wazuh about every pending agent in one call, marks connected ones `connected`, and removes expired, never-connected ones from Wazuh before marking them `expired` (at most two removals a tick). Each change takes its row with `FOR UPDATE SKIP LOCKED`, so a revoke in progress is never overwritten. If Wazuh is unreachable, nothing changes.
5. **Revoke** removes the agent from Wazuh, then deletes it with its link (pending only). **Reissue** gives the same agent a new token if the script wasn't downloaded; otherwise it replaces the agent (remove, re-register with the same details), all in one transaction with the same rollback as create.

### 13.9 Agent detail page (Agents → an agent's name)

`/agents/:id` ([AgentDetailPage.tsx](../frontend/src/features/agents/pages/AgentDetailPage.tsx)) shows one agent and the inventory Wazuh's syscollector module collects on it: Overview (hardware and OS), Events, Files, Configuration assessment, Network, Software, Ports, Processes, and Windows updates on Windows agents. Everyone with `agents.view` can open it, and viewing isn't audited.

1. **Header** (`GET /api/agents/:id`, [get-agent.usecase.ts](../backend/src/application/use-cases/agents/get-agent.usecase.ts)): the agent from Wazuh's `/agents`, or 404. The manager's own `000` is never an agent.
2. **One tab** (`GET /api/agents/:id/inventory/:section`, [get-agent-inventory.usecase.ts](../backend/src/application/use-cases/agents/get-agent-inventory.usecase.ts)): read live from Wazuh's `/syscollector/<id>/<section>` by [wazuh-agent-inventory.ts](../backend/src/infrastructure/integrations/wazuh/wazuh-agent-inventory.ts), whose parsers ([wazuh-syscollector.parsers.ts](../backend/src/infrastructure/integrations/wazuh/wazuh-syscollector.parsers.ts)) turn Wazuh's `" "` into null, convert process memory to bytes for each OS, and join the three network lists into one entry per interface. The real replies they're tested against, and which field each OS reports, are in [tests/fixtures/wazuh-syscollector](../backend/tests/fixtures/wazuh-syscollector/README.md).
3. **Cache**: [cached-agent-inventory.ts](../backend/src/infrastructure/integrations/wazuh/cached-agent-inventory.ts) keeps each answer for 60 seconds (Wazuh rescans hourly), so switching tabs or paging back doesn't call Wazuh again. Errors are never cached.
4. **Lists** (packages, ports, processes, hotfixes) page on the server: `limit` 1 to 100 (default 50), `offset`, and a free-text `search` sent as Wazuh's `search`, never `q` (its query language). The search rules were found on a real manager: it answers 400 for `; & * | ^` and newlines, treats `%` as match-everything, and reads a leading `-` as NOT, so all of these are refused with a clear message ([agents.schema.ts](../backend/src/presentation/validators/agents.schema.ts)). The page checks the same rules before sending.
5. **States**: an agent that never connected has no inventory (Wazuh answers error 2007): the API returns null or an empty list, and the page says "No inventory yet" without asking. A disconnected agent's inventory is its last report, and the page says so.
6. **Remove** (`DELETE /api/agents/:id`, `agents.manage`, so admins only; 10 a minute per admin; [remove-agent.usecase.ts](../backend/src/application/use-cases/agents/remove-agent.usecase.ts)): the **Danger zone** at the bottom of the page. The admin types the agent's name to enable **Remove agent**; a connected agent gets a stronger warning, and the dialog shows the uninstall command for the agent's OS ([uninstallCommands.ts](../frontend/src/features/agents/utils/uninstallCommands.ts)). Afterwards the page goes back to the Agents list with a toast.
   - **Refused:** `000`, the manager itself (400 `AGENT_IS_MANAGER`, before Wazuh is asked); an agent Wazuh doesn't have (404); Wazuh down (503, nothing changed).
   - **One transaction** ([agent.repository.ts](../backend/src/infrastructure/database/repositories/agent.repository.ts)): lock the agent's `pending_agents` row if it has one, remove it from Wazuh (`DELETE /agents?agents_list=<id>&status=all&older_than=0s`), delete that row (its link and stored key go with it), set `agents.removed_at`, and write `agent.removed`. A Wazuh failure rolls it all back. Events and file changes are never touched: they stay until normal retention.
   - **Notice:** afterwards every active admin, the one who removed it included, is emailed who removed which agent, when, its IP, OS and status. Best-effort: without email settings, or when sending fails, the removal still stands and the response's `notified` says how many were emailed.
   - **Coming back:** removal doesn't uninstall the agent software. An agent installed with the install command keeps the enrollment password and registers again by itself within about a minute, as a new ID with the same name, unless it's uninstalled first. One installed from a one-time link has enrollment turned off and can't. `GET /api/agents/:id` returns `installedWithLink` (it has a `pending_agents` row) so the dialog and the email say which; see section 21.

7. **Configuration assessment tab** (`GET /api/agents/:id/sca` and `GET /api/agents/:id/sca/:policyId/checks`, `agents.view`, not audited): Wazuh's SCA results for the agent, read live by [wazuh-agent-sca.ts](../backend/src/infrastructure/integrations/wazuh/wazuh-agent-sca.ts) from `/sca/<id>` and `/sca/<id>/checks/<policy>`. The real replies and every quirk found are in [tests/fixtures/wazuh-sca](../backend/tests/fixtures/wazuh-sca/README.md); the parts that matter:
   - **Shapes:** a policy has `pass`, `fail`, `invalid` (the not-applicable count), `total_checks` and `score`; [wazuh-sca.parsers.ts](../backend/src/infrastructure/integrations/wazuh/wazuh-sca.parsers.ts) turns them into `passed`, `failed`, `notApplicable`, `total`. Wazuh's `result` is `passed`, `failed` or `not applicable` (with a space); the API calls the last one `not_applicable`. Compliance values arrive as one comma-separated string and are split; framework keys are kept exactly as Wazuh sends them, and [sca-frameworks.ts](../backend/src/domain/constants/sca-frameworks.ts) holds their display names (an unknown key is shown as it is). A row Wazuh sends in a shape the parser doesn't know is dropped and logged.
   - **Checks:** `limit` 1 to 100 (default 50), `offset`, `result` (`passed`, `failed`, `not_applicable`), `search` (the inventory's rules; sent as Wazuh's `search`, never `q`) and `id` (one check, so a link to a check that isn't on the page can open it; sent as `q=id=<n>`, which is safe because it only takes a whole number). Sorted by id so paging is stable. Wazuh answers an unknown policy, or a `result` it doesn't know, with an empty 200 and no error, so the policy is looked up in the (cached) policy list first: a missing one is 404 `SCA_POLICY_NOT_FOUND`, an existing one with no matching checks is an empty page, and the validator refuses an unknown `result`.
   - **States:** an unknown agent comes back as `failed_items` code 1701 inside an HTTP 200 (404 `AGENT_NOT_FOUND`). A disconnected or pending agent still returns its last results, and the tab says so; an agent that never connected shows no inventory. Error 2007 (no database) is treated as "no policies", as for syscheck; it has not been seen for SCA.
   - **Why there is no Scan now:** Wazuh has no endpoint that starts an SCA scan. An agent scans when it starts and then every 12 hours, so the tab says results appear after that scan. The policy card shows the last scan time only: Wazuh reports the same value for the start and the end, so there is no duration. The score is passed ÷ (passed + failed), and N/A checks don't count; it is red under 50, amber from 50 to 79, green from 80 (the bands of Wazuh rules 19003 and 19004).
   - **The tab** ([features/sca](../frontend/src/features/sca)): a policy switcher when the agent has several, the policy card, filter chips with the policy's counts, search, and a check drawer (description, rationale, remediation as preformatted text, why N/A, what it checked, compliance by framework). The chosen `policy` and the open `check` are kept in the URL next to `tab=sca`, so a link reopens the same view.

8. **SCA score history** ([sync-sca-scores.usecase.ts](../backend/src/application/use-cases/agents/sync-sca-scores.usecase.ts), run at start and every 15 minutes by [sca-score-sync.job.ts](../backend/src/infrastructure/jobs/sca-score-sync.job.ts) under `lock:sca-score-sync`) saves each agent's policies to `sca_scores` (section 8). The agent overview (item 9) reads the current ones.
   - **Which agents:** all but those that never connected. Disconnected and pending agents keep their last results in Wazuh, so they are included.
   - **Wazuh's request limit:** the Wazuh API takes 300 requests a minute by default (`max_request_per_minute`), counted for all its users together, and refuses the rest with error 6001. One SCA read takes about 15 ms, so an unpaced run would use that up within seconds, and every page that reads from Wazuh would fail for the rest of the minute. The job waits 500 ms between agents, so it makes at most 120 requests a minute; 500 agents take a little over 4 minutes.
   - **When Wazuh fails:** an agent without an answer is counted and the run goes on; after three in a row it stops. Each run starts at a random agent, so three broken agents next to each other can't keep the same agents from ever being saved. An agent removed during the run is skipped. A database error ends the run and is logged.
   - **What is logged:** a summary only when something failed, was skipped (a policy without a valid id or scan time, or a removed agent) or the run stopped early, and a warning when the agent list is full.
   - **Reading it back:** `GET /api/agents/:id/sca/:policyId/history?days=30|90|365` (`agents.view`, not audited) gives the last scan of each UTC day, plus the last one before the range, which is the score that held when it began. Scans without a score are left out. Only the database is read, so an unknown agent or policy has an empty history rather than a 404. The tab draws it with Recharts, in a file of its own that loads with the tab, as steps on a fixed 0 to 100 axis: a score holds until the next scan, and a change of one point shouldn't look like a cliff.
   - **Limits:** there is no history from before the version that added `sca_scores`. A rebuilt Wazuh manager numbers agents from 001 again, so a new agent shows the old one's scores until they age out. A new version of a policy can change a score though the machine didn't; the tooltip shows the number of checks.

9. **Agent overview** (`GET /api/agents/overview`, `agents.view` and `alerts.view`, not audited; [get-agent-overview.usecase.ts](../backend/src/application/use-cases/agents/get-agent-overview.usecase.ts)): what the dashboard needs about all agents, for one call to Wazuh and three database queries. The dashboard page is section 13.15.
   - **Agents** come live from Wazuh, so without Wazuh the answer is 503, as for the Agents page. `status` counts them by status, and `listFull` says the list reached 500. Agents with critical alerts come first, then with high ones, then disconnected ones, then those with more medium alerts, then the lowest score (agents without one last), then by name.
   - **Open alerts** are the new, acknowledged and investigating ones by severity, per agent and in total. `otherOpenAlerts` counts those that belong to no listed agent: the manager's own (`000`), a removed agent's, and those of detection rules that group by address or user. The rows and `otherOpenAlerts` add up to the total, which matches the Alerts page.
   - **Events** are counted over the last 24 hours. It is the slowest query (130 to 430 ms for 2 million events, measured in memory), so its answer is cached for 60 seconds and shared by everyone.
   - **SCA** is the lowest score of the agent's current policies, with all of them listed. `sca` is null when SIEMple hasn't seen a result in the last 2 hours: long enough for a restart or a few failed runs of the job, and it drops agents that have no policies any more. Each policy also has `scoreWeekAgo`, from its last scan at least 7 days ago.

### 13.10 Agent events (Events, and an agent's Events tab)

The first of SIEMple's two log flows (section 18): agents → Wazuh manager → SIEMple's database → the Events page. It never touches Loki.

1. **Agents collect.** What a Wazuh agent reads comes from its own `ossec.conf` plus its groups' shared `agent.conf`. On a Linux host with systemd, Wazuh's installer makes the agent read the journal (`journald`), which has the logins, sudo, SSH and service messages. Without systemd it adds `auth.log`, `syslog` and the like instead. It only adds log files that exist at install time, so logs that appear later are missed. The API therefore keeps a **baseline** in the `default` group's `agent.conf`, between two marker comments ([collection-baseline.policy.ts](../backend/src/domain/policies/collection-baseline.policy.ts)): Linux `dpkg.log` and the auditd log; Windows PowerShell, Defender and Sysmon channels (the agent already reads Application, Security and System). A job ([collection-baseline.job.ts](../backend/src/infrastructure/jobs/collection-baseline.job.ts)) writes it at API start (retrying every minute until Wazuh answers) and checks it hourly; it only ever replaces the text between its markers, compares ignoring whitespace (Wazuh re-indents the file when it saves it), leaves broken markers alone with one warning, and audits each real change (`agent.collection_baseline.applied`). Wazuh pushes the file to the group's agents, which reload within about 30 seconds; a file listed both locally and in the baseline is read once. Up to version 4 the baseline also listed `auth.log`, `secure`, `syslog` and `messages`. That stored every line twice on hosts with a journal, and made Wazuh's own brute-force rules fire at half the tries. Since version 2 the same block also sets which files agents watch (section 13.11).
2. **The manager decides.** It matches events against its ruleset and writes the matches at level 3 and above to `/var/ossec/logs/alerts/alerts.json`, one JSON object per line.
3. **The ingest service stores** ([backend/src/ingest](../backend/src/ingest)), its own container with the `alerts/` folder of the manager's logs volume mounted read-only and the `siemple_ingest` role. `alerts.json` is a hard link to a dated file (`alerts/2026/Dec/ossec-alerts-05.json`); Wazuh rotates it at midnight and later gzips the old day. The reader keeps the open file, reads it to its end when `alerts.json` points elsewhere, then opens the next dated file; after a stop it starts from the checkpoint's dated file, or its `.gz`. Each batch of up to 500 lines and the checkpoint go in one transaction, so nothing is lost or stored twice. Lines that aren't valid alerts are skipped and counted (never logged: they can hold secrets), as are alerts older than the retention or more than six days ahead. On a first start it reads the current dated file from its start, not older days. It logs a status line every minute, which the monitoring profile watches (section 18). Measured: about 2,300 alerts a second, and about 155 ms from Wazuh's timestamp to the stored row. The real alert shapes and the rotation behaviour it's tested against are in [tests/fixtures/wazuh-alerts](../backend/tests/fixtures/wazuh-alerts/README.md).
   - **Source IP and users** come from `data.srcip`, `srcuser` and `dstuser`. Windows events have `ipAddress`, `subjectUserName` and `targetUserName` in `data.win.eventdata` instead; `-` counts as missing. The subject is often the machine account (`HOST$`). Events stored before this mapping keep their empty columns.
4. **Analysts read** (`GET /api/events`, `/api/events/:id`, `alerts.view`). The Events page ([features/events](../frontend/src/features/events)) keeps its filters and open event in the URL like the audit page; severity comes from the Wazuh level (0–6 low, 7–11 medium, 12–14 high, 15 critical, [lib/severity.ts](../frontend/src/lib/severity.ts)). An agent's detail page has the same list on its Events tab. Reading events isn't audited.

### 13.11 File integrity (File integrity, and an agent's Files tab)

Wazuh's file integrity monitoring (syscheck) records each watched file's size, permissions, owner, group, modification time, inode and hashes, and raises an alert when one is added (rule 554), changed (550) or deleted (553). Those alerts arrive like any other through the ingest service (section 13.10); this feature reads them back as file changes and adds what the agent knows about its files now.

1. **What agents watch** comes from the agent's own `ossec.conf` (by default `/etc`, `/usr/bin`, `/usr/sbin`, `/bin`, `/sbin` and `/boot`, scanned every 12 hours) plus the `<syscheck>` part of SIEMple's baseline block, version 5 ([collection-baseline.policy.ts](../backend/src/domain/policies/collection-baseline.policy.ts)), applied by the job in 13.10:
   - **Linux**, watched as changes happen: all of `/etc`; user crontabs (`/var/spool/cron`); `/root/.ssh` and every `/home/*/.ssh`.
   - **Changed lines kept** (`report_changes`) only for text config files where they matter and nothing secret is inside: `sshd_config` and `sshd_config.d`, `sudoers` and `sudoers.d`, `passwd`, `group`, `hosts`, the cron files and folders, `pam.d`, `ld.so.preload`, `/etc/systemd/system`, the profile scripts, `rc.local`, user crontabs and `authorized_keys`.
   - **Never any lines** (`nodiff`) for `shadow`, `gshadow`, SSH host keys, `.ssh/id_*` and `/etc/ssl/private`: their changes still alert, with hashes only, and the drawer says the content never leaves the host. **Ignored** on Linux (version 3): files the system rewrites on its own and nothing runs or reads as configuration, so hiding them hides no foothold. These are `ld.so.cache`, `.pwd.lock`, the `passwd-` / `shadow-` style backups (which change with the originals), the `.lock` files shadow-utils makes for a moment on every account change (six rows per `useradd` in the lab), systemd's `/etc/.updated`, LVM's `archive` and `backup` folders, and CUPS's `subscriptions.conf` and `printers.conf.O`. A plain Wazuh `<ignore>` is a case-insensitive _prefix_, so each also covers names that start with it.
   - **Ignored on Windows**: the 16 Windows Update tasks the Update Orchestrator rewrites many times a day (`System32\Tasks\Microsoft\Windows\UpdateOrchestrator\Schedule Scan` and the like), **by exact name** with an anchored `sregex`. A plain ignore, being a prefix, would also hide an attacker's `Schedule Work Updater`. A new task in that folder is still reported; what's given up is an attacker rewriting one of those named tasks. The pattern is written lowercase with `c:\windows`, as the agent sees the path; on a host where that differs it matches nothing, so the noise shows and nothing is hidden (lab checklist section 13 checks it).
   - **Admins' own paths** come from Settings → File integrity (item 6) and are added at the end of each OS's block under a comment, watched with whodata and without diffs.
   - **Windows**: the startup folders (all users and each user), `System32\Tasks` and `System32\drivers\etc` (lines kept for `hosts`) as changes happen; the Run and RunOnce keys (machine and every user), Winlogon and Defender exclusions in the registry, with the new value, at each scan (Wazuh can't watch the registry live). Windows agents scan every hour instead of Wazuh's 12 hours: `<frequency>` covers files and registry together (Wazuh has no registry-only interval), and a scan took 60–93 seconds on a Windows 11 agent with no noticeable CPU load. A `<frequency>` in the shared `agent.conf` replaces the one in the agent's `ossec.conf`, per the Wazuh docs; lab checklist section 13 checks it on an agent.
   - **Who did it** (`whodata`) is asked for everywhere. Windows records it through its own auditing; Linux needs auditd, and without it the agent logs warnings 6923 / 6913 and watches in real time without the user; the agent's Files tab then says so (item 7). SIEMple installs nothing on hosts.
   - How Wazuh combines this with the agent's own settings, all checked on real agents ([tests/fixtures/wazuh-syscheck](../backend/tests/fixtures/wazuh-syscheck/README.md)): a path in both gets SIEMple's options; the agent's other paths, scan frequency and ignore lists stay; overlapping paths take the most specific entry's options; a listed path that doesn't exist yet is reported when it appears; wildcards are expanded at start and at each scan; Linux diffs need the `diff` program on the host.
2. **Changes** (`GET /api/fim/changes`, `/api/fim/changes/:id`, `alerts.view`): [fim-changes.usecases.ts](../backend/src/application/use-cases/fim/fim-changes.usecases.ts) reads `security_events` through [fim-change.repository.ts](../backend/src/infrastructure/database/repositories/fim-change.repository.ts) (indexes and query planning in section 8), with the Events page's range and cursor rules (24 hours by default, at most 90 days) and filters for agent, change type, an exact path, or a folder (a separator is added, so `/etc/ssh` doesn't match `/etc/sshd`; LIKE wildcards are taken literally). [wazuh-fim.parsers.ts](../backend/src/infrastructure/integrations/wazuh/wazuh-fim.parsers.ts) turns each alert into before and after (Wazuh sends `*_before` only for fields that changed, and a deletion's last state as `*_after`), the diff as one of four kinds (changed lines; "no content changes" when only details changed; withheld by `nodiff`; or Wazuh's own note), and who did it from the alert's `audit` block. A FIM alert of a shape the parser doesn't know is left out of the list; it stays on the Events page.
3. **The page** ([features/fim](../frontend/src/features/fim)) at `/fim` keeps its filters and the open change in the URL. The drawer shows only the fields that changed, the diff (added and removed lines), who did it or "Not recorded on this host", how it was noticed (in real time, with who did it, or at a scan), the rule with its MITRE links, a link to every change of that file, and the raw alert. Reading changes isn't audited.
4. **An agent's Files tab** (`GET /api/agents/:id/fim`, `agents.view`): the files Wazuh's database holds for the agent now, read live by [wazuh-agent-fim.ts](../backend/src/infrastructure/integrations/wazuh/wazuh-agent-fim.ts) from `/syscheck/<id>` (paged on the server, search with the inventory's rules, cached 60 seconds), and the last scan (`/last-scan`, never cached; a scan in progress has no end yet). Each file links to its changes. An agent that never connected has no files (Wazuh's error 2007 becomes an empty list).
5. **Scan now** (`POST /api/agents/:id/fim/scan`, `agents.manage`, so admins only; 6 a minute per user): asks Wazuh to rescan that agent (`PUT /syscheck`), answers 202, and is audited (`agent.fim_scan.requested`). A disconnected agent gets 409 `AGENT_NOT_ACTIVE`. It also sets a new cache marker for the agent, so the file list read after the scan is fresh. The tab checks the last scan every 2 seconds until it has an end, for up to 15 minutes, then reloads the list. A scan ends only once its alerts are sent, at most 50 a second by default: 10,000 new files took 3 minutes 22 seconds.
6. **Settings → File integrity** (`GET` / `PUT /api/settings/file-integrity`, `agents.manage`, since it changes what agents do; saves 10 a minute per admin). The page is [features/fim-settings](../frontend/src/features/fim-settings), at `/settings/file-integrity` among the Settings tabs. Admins add extra **watched** and **ignored** paths per OS, at most 50 of each. SIEMple's own paths are listed read-only beside them and can't be removed. The lists live in `fim_settings` (section 8) and go into the baseline block, so every agent in the `default` group gets them. Saving rewrites `agent.conf` at once; if Wazuh can't be reached, the save still stands and the hourly job writes it later (the answer says `applied`, `pending` or `conflict`).
   - **Strict checks** ([fim-paths.policy.ts](../backend/src/domain/policies/fim-paths.policy.ts)) run on save and again before every write, so nothing is trusted from the database:
     - full paths only (`/…`, or `C:\…` / `%VAR%\…` from a short allowlist), at most 255 characters;
     - no control characters, no XML special characters (`< > & " '`) and no commas, which Wazuh would read as a list;
     - no `.` / `..`, doubled separators, short names (`PROGRA~1`), `/proc`, `/sys`, `/dev`, `/run` or a bare root;
     - wildcards only in watched paths.
     - An ignore may not cover, or sit inside, any path SIEMple watches for persistence or secrets (the `*_PROTECTED` lists), nor one of the admin's own watched paths. It's matched the way Wazuh matches it: a case-insensitive prefix, so `/etc/sudo` is refused because it would hide `/etc/sudoers`.
     - Ignores are plain paths, never `sregex`. Admin paths get no diffs, so no file content leaves a host because of them.
   - **Each change is audited** (`agent.fim_settings.changed`) with the lists before and after and what was added and removed. Two admins saving at once: the second gets 409 `FIM_SETTINGS_CHANGED_ELSEWHERE` and reloads.
7. **Notices on the Files tab** (`GET /api/agents/:id/fim/capabilities`, `agents.view`, not audited) say what the agent can't record. Both signals were checked on real agents first ([tests/fixtures/wazuh-syscheck](../backend/tests/fixtures/wazuh-syscheck/README.md)).
   - **Who made each change.** When whodata can't start, the agent switches those paths to real time in memory. Its live settings (`GET /agents/{id}/config/syscheck/syscheck`, cached 60 s) then list them as `realtime` without `check_whodata`. Only the baseline's own paths are judged. An agent that isn't connected, or hasn't received the baseline yet, shows nothing.
   - **What changed inside a config file.** Linux agents run the `diff` program for each change. When that fails (error 6714, only in the agent's own log), the change arrives without its lines. The newest content change on a baseline diffs path in the last 30 days (up to 200 changes) decides. Without one, a missing `diffutils` in the package inventory warns early ("will likely arrive without"). Windows and macOS never get this notice.
   - [fim-capabilities.policy.ts](../backend/src/domain/policies/fim-capabilities.policy.ts) holds the rules. Everyone who sees the tab sees the notices; only `agents.manage` users see the fix commands (install `auditd` / `diffutils`, then restart the agent). If the check fails, the tab shows nothing extra.

### 13.12 Alert queue (Alerts, and Settings → Alerts)

Wazuh events at or above a level an admin sets become **alerts**, grouped by rule and agent. SIEMple's own detection rules (section 13.13) raise alerts in the same queue. Analysts triage them through a status workflow; new high and critical alerts are announced by email and Telegram. Tables in section 8.

1. **Severity** comes from the Wazuh level, with the same bands as the Events page ([alert-severity.policy.ts](../backend/src/domain/policies/alert-severity.policy.ts)): 0–6 low, 7–11 medium, 12–14 high, 15–16 critical. The default threshold of 10 therefore makes levels 10–11 medium alerts. Notifications start at high by default, which leaves out Wazuh's brute-force rules (level 10); an admin can lower **Notify from** to medium to have them announced.
2. **Creation** ([process-alert-events.usecase.ts](../backend/src/application/use-cases/alerts/process-alert-events.usecase.ts), run every 5 seconds by [alert-creation.job.ts](../backend/src/infrastructure/jobs/alert-creation.job.ts) under the lock `lock:alert-creation`, so once across API replicas). It runs in the API, not in the ingest service, which can only insert events and has no route out.
   - Each batch is one transaction: lock the cursor in `alert_checkpoints`; read events with `id` above it, at most 5,000 ids ahead, at or above `min_level`, in id order (the events primary key, per partition); group them; extend or open alerts; link the events; queue notifications; move the cursor to the end of the span. A crash rolls all of it back and the next tick reads the same events again.
   - **The cursor is safe only because ingest is one process committing one batch at a time**, so when id N is visible every lower id is committed. Ids burned by `ON CONFLICT DO NOTHING` leave gaps, which don't matter. A second writer to `security_events` would need a different cursor.
   - **Grouping** ([alert-grouping.policy.ts](../backend/src/domain/policies/alert-grouping.policy.ts)): an event joins the open alert for the same rule and agent when its time is within the window (default 15 minutes) of that alert's `first_seen`…`last_seen` span. The window slides, so a brute force lasting hours stays one alert. Beyond it, or once the alert is resolved or closed as a false positive, a new alert opens.
   - Links are inserted with `ON CONFLICT DO NOTHING` and `count` grows only by the rows actually inserted, so a re-run never double-counts.
   - A threshold change applies to new events only. The migration started the cursor at the newest event, so history from before the upgrade isn't queued.
3. **Workflow** ([alert-transitions.policy.ts](../backend/src/domain/policies/alert-transitions.policy.ts)): New → Acknowledged → Investigating are open; from any open status you can move to any later one, including Resolved or False positive. Resolved and False positive reopen only to Investigating. Permissions are in section 7.
   - **Assignee:** an active user whose role can triage (or work escalated alerts, when the alert is escalated), or nobody.
   - **Escalate:** open alerts only, one way for now. After it, every change needs `alerts.work_escalated`.
   - **Notes:** 1–4000 characters, at most 500 an alert, append-only. Adding one locks the alert row and re-checks escalation and the limit.
   - **Every change carries the `version` it started from.** One conditional `UPDATE … WHERE version = $n RETURNING` and its audit row commit in one transaction. A stale version answers 409 `ALERT_CHANGED_ELSEWHERE`; the drawer then shows the other person's change and asks to check it and try again.
4. **Notifications.** A new alert at or above **Notify from** (`notify_min_severity`, default high), when no alert for the same rule and agent was announced within the cooldown (default 30 minutes; 0 turns it off), gets `notified_at` and one outbox row per enabled channel, inside the creation transaction. Creation never waits on sending.
   - [alert-notification.job.ts](../backend/src/infrastructure/jobs/alert-notification.job.ts) runs every 10 seconds (lock `lock:alert-notifications`) and claims up to 10 due rows with `FOR UPDATE SKIP LOCKED` and a 5-minute lease, so a sender that dies mid-send only delays a message.
   - A failure is retried after 1, 5 and 15 minutes, then marked failed. **A Telegram 429 is different**: Telegram says how long to wait (`retry_after`), so the notification is put back for that long (plus a second, at most 15 minutes) _without_ using up an attempt, and the rest of that tick's Telegram notifications are put back with it, unsent. One that has waited more than an hour is dropped as failed. Deferred rows stay pending with the 429 recorded, so the Delivery panel counts them as retrying. Each failure is logged with the alert id and channel only. Rows for a channel turned off since are marked failed with "channel off".
   - **Updates to an alert** ([alert-lifecycle-notice.ts](../backend/src/application/use-cases/alerts/alert-lifecycle-notice.ts)). After creation, an alert can announce being **escalated**, **reopened** (a closed alert moved back to Investigating), **assigned** (not when someone is taken off) or **closed** (resolved or false positive). Which of these are sent is `notify_events` in Settings → Alerts: escalated and reopened by default. Escalation is announced at any severity, since a person chose it; the others follow **Notify from**. The outbox rows are inserted in the same transaction as the change and its audit row, so a refused or stale change queues nothing. They skip the cooldown and never touch `notified_at`, which only governs new alerts. Escalating means the alert needs Tier 2; it does not change the severity. Telling the assignee personally is not done: every channel goes to the shared recipient list and chat.
   - **Delivery status** ([get-alert-delivery-status.usecase.ts](../backend/src/application/use-cases/alert-settings/get-alert-delivery-status.usecase.ts), `GET /api/settings/alerts/delivery`, `settings.manage`). Per channel, over the last 24 hours: sent, failed and retrying counts, the last send and failure, and the last error, plus the 20 newest failures with their alert ids. [`channelHealth`](../backend/src/domain/policies/alert-notification.policy.ts) turns that into a state: **failing** (the latest finished attempt failed and nothing has gone out since), **degraded** (failures in the window, but the latest send worked), **working**, **no data yet** or **off**. Settings → Alerts shows it in a Delivery panel, and administrators see a banner on the Alerts page while a channel is failing. The counts come from the outbox. A **test notification** is recorded in `alert_channel_checks` and counts as evidence for the state and the last send or failure, but not in the counts: [`withLatestCheck`](../backend/src/domain/policies/alert-notification.policy.ts) lets a test that goes through clear a failing channel, and a test that fails turn a working one failing. Each channel also reports its `lastTest`. A **token check** (`POST /api/settings/alerts/telegram/check`) is not delivery evidence, because a valid token doesn't prove the chat id. A failed new-alert notice can be re-sent by hand (next point).
   - **Re-sending missed alerts** ([resend-missed-alerts.usecase.ts](../backend/src/application/use-cases/alert-settings/resend-missed-alerts.usecase.ts), `POST /api/settings/alerts/delivery/resend` with `{ channel }`, `settings.manage`, 3 per 15 minutes). Each channel in the delivery status reports `resendable`: how many failed new-alert notices from the last 24 hours belong to alerts that are still open (`willSend`, capped at 20, and `open`) and how many to alerts that were closed since (`closed`). The re-send is one statement ([REQUEUE_FAILED_SQL](../backend/src/infrastructure/database/repositories/alert-notification.repository.ts)): it takes the newest 20 `failed` rows with `event = 'created'` for open alerts, sets them back to `pending` with the attempts, error and `failed_at` cleared and `context.resent = 'true'`, and makes them due one second apart in the order the alerts were raised. A second call finds nothing left, so double submits queue once. Update notices (escalated, assigned, reopened, closed), rows older than 24 hours and rows that are pending or sent are never touched. The channel must be turned on and **not failing** (`409 ALERT_CHANNEL_FAILING`): a re-send into a broken channel would fail again, and a test that goes through clears "failing". The message gets the line "Sent late: it could not be delivered when it was raised." The re-send is audited as `alert.settings.notifications_resent`. The ordinary delivery job sends them, with its retries and the 429 handling.
   - **Telling people a channel broke** ([monitor-channel-health.usecase.ts](../backend/src/application/use-cases/alert-settings/monitor-channel-health.usecase.ts), run every minute by [channel-health-monitor.job.ts](../backend/src/infrastructure/jobs/channel-health-monitor.job.ts) under `lock:channel-health`). It reads the same per-channel assessment as the Delivery panel ([channel-status.ts](../backend/src/application/use-cases/alert-settings/channel-status.ts)), so the two agree. A break opens only when real notifications gave up and the channel is failing: a failed test on a channel with no failed notifications opens nothing, since the admin is already looking. It closes as soon as the channel is not failing, which a test that goes through also shows, and it doesn't reopen on the old outbox failure. An open break with no notice sent is announced through another turned-on channel that isn't failing (email if Telegram broke, Telegram if email did): the right to send is taken in `alert_channel_state` first and given back if the send fails, so the next run tries again. The notice names the cause and what to do, not the raw error, and links to Settings → Alerts. When the break closes and was announced, one "delivering again" notice goes out, through any turned-on channel that isn't failing, the recovered one included. A break with no other channel to carry it waits. It is switched off with `notify_channel_failures`, in which case breaks are still tracked but nothing is sent. There are no reminders while it lasts; the banner and the panel stay.
   - **Bursts and the digest** ([queue-new-alert-notification.ts](../backend/src/application/use-cases/alerts/queue-new-alert-notification.ts), [deliver-alert-notifications.usecase.ts](../backend/src/application/use-cases/alerts/deliver-alert-notifications.usecase.ts), [alert-digest.ts](../backend/src/application/use-cases/alerts/alert-digest.ts)). When an alert is about to be queued for a channel, the creation batch counts the new-alert notifications queued for that channel in the last 2 minutes (not counting held ones, in the same transaction, so a burst inside one batch is seen as it builds). At or above `digest_threshold`, and unless the alert is critical or `notify_digest` is off ([`shouldHoldForDigest`](../backend/src/domain/policies/alert-notification.policy.ts)), the row is **held**: `context.digest = 'true'`, due in 2 minutes, and every row held for that channel shares the due time of the first one that is still waiting ([HOLD_NOTIFICATION_SQL](../backend/src/infrastructure/database/repositories/alert-creation.repository.ts)), so one burst is one digest. The ordinary claim leaves held rows alone; each delivery tick also claims the held rows that are due, up to 200, and sends one digest per channel: counts by severity and the five most frequent rules, never every alert. A rule is one line however many agents it fired on (`alerts` and `agents` counts, and the agent's name when it was just one), so a burst of one rule across nine agents reads "9 alerts on 9 agents", not nine lines of one. The digest stands or falls as one: on success every row is marked sent, on failure each row gets the usual retry or failure, and a 429 puts them all back. Only new-alert notices are held: update notices, test notices and re-sends are not, and a re-send clears the flag. A held alert is delayed by up to 2 minutes; cooldown and `notified_at` are set when it is queued, held or not. The delivery status reports `held` for each channel.
   - **Email** uses the SMTP settings from Settings → Email and counts as sent if any recipient got it. **Telegram** calls `sendMessage` with plain text (no parse mode, so a rule description can't inject markup). The layout ([alert-message.ts](../backend/src/infrastructure/services/templates/alert-message.ts), [digest-message.ts](../backend/src/infrastructure/services/templates/digest-message.ts), [channel-notice-message.ts](../backend/src/infrastructure/services/templates/channel-notice-message.ts), with the markers in [message-layout.ts](../backend/src/domain/constants/message-layout.ts)) puts the severity first, then what happened, then the facts: the severity as 🔴 🟠 🟡 🔵 plus its word, the description capped at 200 characters, the time as `YYYY-MM-DD HH:mm UTC`, and only plain characters, so truncation can't cut a tag in half, cut to 4096 characters, with a 10-second timeout. Both link to `<base URL>/alerts?alert=<id>`.
   - **The bot token** is encrypted at rest, never returned by the API, and scrubbed from errors (the request URL carries it); a test checks it appears in no log line or audit row. The Grafana alerts in section 18 use their own `TELEGRAM_BOT_TOKEN` from `.env`; the alert queue may use the same bot.
5. **The page** ([features/alerts](../frontend/src/features/alerts)) at `/alerts`, first in the top bar for `alerts.view`: counts of open alerts by severity, filters (status, open by default; severity; agent; assignee or Assigned to me; a MITRE technique, set by a link from the MITRE ATT&CK page and shown as a chip that removes it; a detection rule, set by **View alerts** on the Detection rules page, as a chip with its name; time range on `last_seen`, 30 days by default, at most 90) and a keyset-paged table. Filters and the open alert live in the URL. The drawer shows the alert, buttons for what the user may do (hidden otherwise), notes, the linked events (each opens on the Events page; aged-out ones show as expired; for a rule over the audit log, the number of entries instead) and the history, read from the audit log through `GET /api/alerts/:id/history` so analysts don't need `audit.view`. Reading alerts isn't audited.
   - **By MITRE technique** ([count-alert-techniques.usecase.ts](../backend/src/application/use-cases/alerts/count-alert-techniques.usecase.ts), `GET /api/alerts/mitre`, `alerts.view`). Alerts per main technique, by severity, with the counts of its sub-techniques. It takes the list's filters and defaults, `rule` included, though the MITRE page doesn't offer that one. It counts alerts, not events. An alert with two techniques counts in both, so the counts can add up to more than `total`; `untagged` is the alerts with none. Replaced ids count under the id in use now (section 13.13), and ids MITRE doesn't have are returned too. `GET /api/alerts?mitre=T1110` lists exactly the alerts behind a count: a main technique with its sub-techniques and the ids it replaced, a sub-technique alone. The `mitre` filter on `GET /api/events` is different: it matches the stored id exactly.
6. **Settings → Alerts** ([features/alert-settings](../frontend/src/features/alert-settings), `settings.manage`): threshold, window, **Notify from** (low, medium, high or critical), cooldown, email on/off with up to 10 recipients, Telegram on/off with chat id and a write-only token (Replace or Remove; leaving it alone keeps it). A channel can't be turned on without what it needs. **Saving a new token asks Telegram `getMe`** ([find-telegram-chats and update use cases](../backend/src/application/use-cases/alert-settings/alert-settings.usecases.ts)): a token Telegram answers 401 or 404 to is refused with `TELEGRAM_TOKEN_REJECTED` and nothing is saved; if Telegram can't be reached or answers 5xx, the token is saved unchecked and the bot's name stays empty. The checked bot's username is stored and shown. **Find chat ID** (`POST /api/settings/alerts/telegram/chats`, `settings.manage`, 10 per 15 minutes) calls `getUpdates` with the token typed in the form, or else the stored one, and lists the chats the bot has seen (private, group, supergroup, channel; at most 20, newest first) from messages, channel posts and the bot being added. It sends no offset, so nothing is marked as read. The token must match the `@BotFather` shape before it reaches the URL. If Telegram refuses (for example 409 when the bot has a webhook), the endpoint still answers 200 with the reason and a plain cause. **Check now** (`POST /api/settings/alerts/telegram/check`, `settings.manage`, 10 per 15 minutes) asks `getMe` about the saved token and stores the bot's username, only if that token is still the stored one and without moving the settings version; a refusal is answered with the reason, not as an error, and audited as `alert.settings.telegram_token_check` (outcome and bot, never the token). Each lookup is audited as `alert.settings.telegram_chat_lookup` with the outcome, the number of chats and where the token came from; never the token or the chats. Saves carry `version` (409 `ALERT_SETTINGS_CHANGED_ELSEWHERE` offers to load the latest). **Send test notification** sends to each enabled channel of the saved settings at once, outside the outbox, and shows the result per channel. Without `SETTINGS_ENCRYPTION_KEY` a token can't be saved; the page says so.

### 13.13 Detection rules (Detection rules)

SIEMple's own rules, next to Wazuh's. A rule reads stored events or the audit log and raises alerts in the queue of section 13.12. Four are built in, and Tier 2 analysts and administrators add more. Table in section 8, permissions in section 7.

| Built-in rule                   | Looks for                                                                      | At the start |
| ------------------------------- | ------------------------------------------------------------------------------ | ------------ |
| SIEMple login guessing          | 5 failed SIEMple sign-ins from one address in 5 minutes (audit log)            | on           |
| SSH password guessing           | 5 of Wazuh rules 5710, 5712, 5716, 5760, 5763 from one source IP in 10 minutes | on           |
| User account created or enabled | Every event of Wazuh rule 5902 or 60109, per agent                             | on           |
| Windows password guessing       | 5 of Wazuh rule 60122 from one source IP in 10 minutes                         | off          |

All four raise high alerts.

1. **The engine** ([process-detection-rules.usecase.ts](../backend/src/application/use-cases/detection-rules/process-detection-rules.usecase.ts), run every 10 seconds by [detection-rules.job.ts](../backend/src/infrastructure/jobs/detection-rules.job.ts) under `lock:detection-rules`).
   - Each enabled rule has its own cursor and reads what is new since it, up to 5,000 ids a batch and 10 batches a run. A batch locks the rule row, and its alerts, notifications and cursor commit together, so a crash counts nothing twice.
   - Audit rules read up to 10 seconds ago, so an entry still being committed isn't passed over. Their alerts come 10 to 20 seconds after the last entry they needed.
   - Rows with no value for the field a rule groups by are ignored. A loopback source IP is grouped per agent, since it is a different machine on each.
2. **Counting** ([evaluate-rule.ts](../backend/src/application/use-cases/detection-rules/evaluate-rule.ts), [rule-grouping.policy.ts](../backend/src/domain/policies/rule-grouping.policy.ts)).
   - An event joins an open alert of the same rule and group when it is close enough in time: the grouping window from Settings → Alerts, or the rule's own window if that is longer. Otherwise a slow attack would open an alert per event.
   - A threshold rule then looks for a window that reaches the count. Events from before the rule was turned on count too, but at least one must be new, so history alone never raises an alert. What a closed alert already covered isn't counted again.
   - The same line can arrive from two logs of one host, for example when an administrator adds `auth.log` on a host that already reads `journald`. So each agent counts as its busiest single log, and the agents are added up ([rule-threshold.policy.ts](../backend/src/domain/policies/rule-threshold.policy.ts)). The alert still links every event, so its count can be higher than the rule's.
   - A match rule raises an alert for every event that doesn't join one.
3. **A failing rule** keeps its cursor, saves the reason in `last_error` and tries again on the next run, so it catches up once it works. The other rules carry on. Turning it off and on skips what it hasn't read.
4. **Changing rules** ([detection-rule-changes.usecases.ts](../backend/src/application/use-cases/detection-rules/detection-rule-changes.usecases.ts)). Every change carries the `version` it started from and commits with its audit row.
   - Built-in rules: only the severity, count and window can change, and they can't be archived. Custom rules: everything but the type, source and grouping. Section 20 says why.
   - **Turning a rule on starts it at the newest row**, so what arrived while it was off doesn't raise an alert by itself.
   - **Archiving is permanent.** Open alerts of the rule stay open for triage.
   - At most 100 rules that aren't archived, built-in ones included, because each enabled one runs queries every 10 seconds.
5. **The page** ([features/rules](../frontend/src/features/rules)) at `/rules`, for `alerts.view`. The tab and the open rule are in the URL (`/rules?rule=<id>`).
   - Each rule is written out as one sentence ([sentence.ts](../frontend/src/features/rules/utils/sentence.ts)), which follows the form while you type.
   - Fields that can't change are shown as text with the reason. New rules start turned off, unless "Turn on now" is set. A new rule can also start from a hunt (section 13.16).
   - **When someone else changed the rule**, saving answers 409. What you typed stays, the form lists what they changed, and Save is off until their version is loaded. If the rule was changed and changed back, it says the settings are the same as before.
   - Turning a rule off and archiving ask first. So does closing the form with unsaved changes.
   - The field and operator table in [ruleFields.ts](../frontend/src/features/rules/constants/ruleFields.ts) is a copy of the server's [detection-rules.ts](../backend/src/domain/constants/detection-rules.ts). Change both. The server checks every rule again.
6. **From an alert:** the rule's name opens the rule, archived or not. An alert keeps the name it was raised with, so the two can differ after a rename. An audit log rule has no linked events, so the alert shows how many entries it counted and, with `audit.view`, a link to the audit log at that time. The audit log can't be searched by address, so that page shows everyone's entries from that time.
7. **From a rule to its alerts:** **View alerts** in the rule's drawer opens `/alerts?rule=<id>&status=all&range=90d`.
   - `rule` is `source = 'rule' AND rule_ref = <id>`, never `rule_id`, which is Wazuh's. An unknown rule gives an empty list, an invalid id 400.
   - The number of the last 24 hours isn't the link: it goes by when an alert was created, the list by its last activity, so the two can differ.
   - The chip shows the rule's current name, or "Detection rule" when it can't be loaded; the list doesn't wait for it.
8. **Trying a rule out:** **Test on last 7 days** in the rule's form shows about how many alerts the rule would have raised, and saves nothing. It works on unsaved changes ([preview-detection-rule.usecase.ts](../backend/src/application/use-cases/detection-rules/preview-detection-rule.usecase.ts)).
   - It uses the engine's own `evaluateRule`, on matches already read into memory. The rule's real alerts are left out: matches would join them, and the count would be too low.
   - The rows are read in one read-only transaction, 5 seconds at most per query; after that it answers 422. It is not a 5xx, because those count towards the "API error rate high" alert.
   - Events are limited by id and by `event_time`. The time lets Postgres skip older daily partitions.
   - At most 50,000 matches, the newest. Working out the alerts holds up the API's other requests, about 45 ms for that many. Over the cap the answer is `partial`, and its period starts at the oldest match read.
   - The period also starts later when fewer than 7 days are stored.
   - Any edit clears the result, and an answer that comes after an edit is dropped.
   - Every audit rule needs `audit.view` here, built-in ones too, because the result shows addresses from the audit log. Tier 2 can change the built-in login rule but not test it.

**Good to know when reading its alerts**

- **Made-up SSH users count twice.** One try logs both "Invalid user" and "Failed password for invalid user", and Wazuh tags both 5710. So the SSH rule fires after 3 tries with made-up names and 5 with a real account.
- **Docker Desktop hides client addresses.** Every SIEMple sign-in seems to come from Docker's gateway there, so the login rule counts everyone together. It is only meaningful on Linux Docker Engine.
- More limits are in section 21: exact technique ids, late events, and agents that reconnect.

**MITRE ATT&CK names.** SIEMple keeps a copy of **ATT&CK Enterprise 20.2** and never calls MITRE. The rule form suggests techniques from it; a newer technique can still be typed by its id. Three files are generated:

| File                                                                              | Holds                                                                                                                                                 |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [mitreTechniques.ts](../frontend/src/features/mitre/constants/mitreTechniques.ts) | Id and name of the 706 techniques and sub-techniques in use                                                                                           |
| [mitreTactics.ts](../frontend/src/features/mitre/constants/mitreTactics.ts)       | The version, the 15 tactics in matrix order, and the tactics of each of the 227 main techniques. A sub-technique belongs to its main technique's cell |
| [mitre-replaced.ts](../backend/src/domain/constants/mitre-replaced.ts)            | The 149 ids that MITRE has replaced, each with the id in use now                                                                                      |

**To update them:**

1. Download `enterprise-attack.json` (about 55 MB) from [attack-stix-data](https://github.com/mitre-attack/attack-stix-data). Keep it outside the repository.
2. Run `node backend/scripts/generate-mitre.mjs <path to the file>`. It writes nothing if the data doesn't add up, and says why.
3. Check the year in MITRE's [LICENSE.txt](https://github.com/mitre-attack/attack-stix-data/blob/master/LICENSE.txt) against `COPYRIGHT` in the script.
4. Change the version and counts here and in the tests.

**Old ids are translated on reading.** Wazuh still sends ids that MITRE has replaced: `T1562.001` is now `T1685`. Events, alerts and rules keep the id they were stored with, because it is what Wazuh reported, rules match ids exactly, and MITRE can change them again. Code that groups by technique uses [mitre.policy.ts](../backend/src/domain/policies/mitre.policy.ts), which gives the current id and its main technique. An id it doesn't know comes back as it is (or as its main technique). That includes the 12 ids MITRE retired without a replacement, such as `T1043`.

MITRE's license asks for its copyright notice and the license itself with every copy:

> © 2026 The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation.
>
> The MITRE Corporation (MITRE) hereby grants you a non-exclusive, royalty-free license to use ATT&CK® for research, development, and commercial purposes. Any copy you make for such purposes is authorized provided that you reproduce MITRE's copyright designation and this license in any such copy.

MITRE ATT&CK and ATT&CK are registered trademarks of The MITRE Corporation. The data comes "as is", without warranty; the disclaimers are in MITRE's [LICENSE.txt](https://github.com/mitre-attack/attack-stix-data/blob/master/LICENSE.txt).

### 13.14 MITRE ATT&CK page (MITRE ATT&CK)

[MitrePage.tsx](../frontend/src/features/mitre/pages/MitrePage.tsx) at `/mitre`, in the side bar for `alerts.view`, shows which attack techniques the alerts point to: one column per tactic, one cell per main technique. The numbers come from `GET /api/alerts/mitre` (section 13.12), the names and columns from the generated data (section 13.13).

- **It shows alerts, not protection.** An empty cell means no alert. The Rules view below tells whether any rule looks for the technique.
- **Two alert views.** **With alerts** (the default) shows only the tactics and techniques that have alerts, and names the other tactics in one line. **All techniques** shows all 15 tactics and 227 main techniques. On a phone the page is always a list of what has alerts.
- **Cells.** The number is alerts, including those of the sub-techniques. The color is the worst severity among them. A technique that belongs to several tactics appears in each, with the same count, so columns don't add up to a total.
- **Other techniques**, below the matrix, holds ids with no place in this version: retired without a replacement, or newer than SIEMple's copy.
- **Filters**: time range, status, severity and agent, with the same defaults as the alert list (open, last 30 days). They live in the URL with the view and the open technique.
- **The drawer** shows a technique's alerts by severity, its sub-techniques and its tactics, and links to MITRE's page. **Show these alerts** opens the Alerts page with the same filters, so both show the same number.

**Rules view** (`/mitre?view=rules`): which techniques the rules look for, from `GET /api/rules/mitre` ([get-rule-coverage.usecase.ts](../backend/src/application/use-cases/detection-rules/get-rule-coverage.usecase.ts)). It joins SIEMple's own rules with those of Wazuh, read from its API ([wazuh-ruleset.ts](../backend/src/infrastructure/integrations/wazuh/wazuh-ruleset.ts)) and kept for 10 minutes.

| State         | When                                                                                         |
| ------------- | -------------------------------------------------------------------------------------------- |
| Raises alerts | A SIEMple rule that is on, or a Wazuh rule at or above the alert level in Settings → Alerts  |
| Events only   | Only Wazuh rules below that level                                                            |
| No rule       | None of these. The drawer still names a SIEMple rule that is off                             |
| Unknown       | Wazuh didn't answer and no SIEMple rule raises alerts for it. It is never shown as "No rule" |

- **A rule is not protection.** It only works if the logs it needs reach SIEMple, and Wazuh has rules for many products you may not use.
- A main technique includes the rules of its sub-techniques, and replaced ids count under the id in use now.
- Wazuh's API lists a rule changed with `overwrite="yes"` twice; only the site's version counts. Rules below level 3 are left out, because Wazuh doesn't record their matches unless `log_alert_level` is lowered.
- The alert filters are hidden here, since rules don't depend on them. They come back with the alert views. The drawer has a **Rules** section in every view.

### 13.15 Dashboard (Dashboard)

`/dashboard`, the page everyone lands on after signing in ([DashboardPage.tsx](../frontend/src/features/dashboard/pages/DashboardPage.tsx)). It answers "which machine first?" from one request, `GET /api/agents/overview` (section 13.9, item 9), so it needs `agents.view` and `alerts.view`.

- **Tiles:** active agents, and open alerts grouped as on the Alerts page. There is no single total: most open alerts are low, so one big number would alarm for nothing.
- **Table:** every agent in the API's order. The configuration score is the lowest of its policies, in the colours of the Configuration assessment tab. A dash explains itself on hover and to screen readers.
- **Links** open the matching alerts, events or score. Alert links ask for 90 days, because the counts have no time limit and the Alerts page shows 30 days by default. An open alert with no activity for over 90 days is counted but not listed there.
- **Alerts on no listed agent** are counted in the tiles, and a line below the table says how many there are.
- **Refresh:** every 60 seconds while the tab is visible, and at once when it is shown again ([useVisibleInterval.ts](../frontend/src/hooks/useVisibleInterval.ts)). A dashboard left open on screen therefore stays signed in past the 7 days a refresh token lasts.
- **When Wazuh is down:** a failed refresh keeps the old numbers and says when they are from. A failed first load shows the error, **Try again** and a link to Alerts, which works without Wazuh.
- **Change in 7 days:** below a score, only when it changed. It compares the policy the score comes from with itself, because a week ago another policy may have been the lowest. The full history is on the agent's Configuration assessment tab.
- **No sorting or search yet:** the order is the point of the page.

### 13.16 Threat hunting (Threat hunting)

`/hunt`, for `alerts.view` ([HuntPage.tsx](../frontend/src/features/hunt/pages/HuntPage.tsx)), answers "has this happened before?". It searches stored events with the conditions of a detection rule, raises no alert and changes nothing.

- **What it searches:** one to five conditions that must all match, with the fields and tests of a rule on events (section 13.13). Text (3 characters or more) and a time range narrow it further. The text search is the one on the Events page.
- **Time range:** the last 7 days by default, 90 at most. Results are newest first, in pages, without a total: counting would mean reading every match.
- **The API** ([search-hunt.usecase.ts](../backend/src/application/use-cases/hunts/search-hunt.usecase.ts)) is `POST /api/hunts/search`. It only reads; it is a POST because conditions are nested. Like reading events, it isn't audited.
- **The query** ([hunt.query.ts](../backend/src/infrastructure/database/queries/hunt.query.ts)) joins the Events page's filter with the rule engine's conditions. It doesn't use the engine's whole query, which leaves out events with no value to group by. So a hunt can find more events than a rule with the same conditions counts.
- **Limits:** a read-only transaction, 5 seconds per query (then 422, as for a rule test), and 30 searches a minute per user. Each page of results counts as a search. With 900,000 made-up events, the slowest 7-day hunt took 29 ms and the slowest 90-day one 1.1 s.
- **The hunt is in the URL**, so refresh, Back and a shared link show the same one. It runs on **Search** or when a link is opened, never while typing. After an edit the old results stay, with a note to search again.
- **A link with an invalid part** fills in the rest of the form but doesn't run: without one of its conditions, a hunt would find more than was meant.
- **A link holds up to 6,000 characters.** nginx refuses addresses over 8 KB, so a longer hunt could not be refreshed or shared.
- **Save as rule**, above the results, opens the new rule form (section 13.13) with the hunt's conditions ([links.ts](../frontend/src/features/rules/utils/links.ts)). Only people with `rules.edit` see it, and it is off while the hunt has edits that weren't searched. It saves nothing by itself: the hunt travels in the address, and the rule is checked and audited like any other when it is created.
- **A rule from a hunt starts** as every match, grouped by agent, turned off, with the techniques its conditions name. The time range is left out, because rules check new events only.
- **The form warns when the rule can match more than the hunt did:** the hunt also searched for text, which rules can't, or part of the link wasn't valid and was left out.
- **Saved hunts** ([saved-hunts.usecases.ts](../backend/src/application/use-cases/hunts/saved-hunts.usecases.ts), [SavedHuntsDrawer.tsx](../frontend/src/features/hunt/components/SavedHuntsDrawer.tsx)): **Save hunt** keeps the searched conditions, text and range under a name, up to 50 per person. **Saved hunts** lists them in Mine and Team. Opening one goes to its ordinary link, so it is checked again and searches the newest events.
- **Private or shared:** a hunt is private unless its owner shares it. Someone else's private hunt is never returned, to administrators either, and answers 404 as if it didn't exist. Tier 2 and administrators can stop sharing a hunt, which leaves it with its owner.
- **To change what a saved hunt searches**, save another under the same name; the page asks before it replaces the first. Renaming one to a name already used is refused instead.
- **Every change is audited** in the same transaction, with the whole hunt before and after. So administrators can read private hunts in the audit log, and the page says so when one is saved.

### 13.17 Malware (Malware)

`/malware`, for `alerts.view` ([MalwarePage.tsx](../frontend/src/features/malware/pages/MalwarePage.tsx)), lists what Microsoft Defender and Wazuh's rootkit checks (rootcheck) reported, one row per finding instead of one per event. It only reads stored events: there is no table of its own, and nothing on the page changes an agent.

- **Defender:** only detections and the actions on them, chosen by Windows event ID: 1006, 1015 and 1116 report a detection; 1007, 1008, 1009, 1117, 1118 and 1119 report an action. Health, update and settings events are left out.
- **Rootkit checks:** events in Wazuh's `rootcheck` group, except its policy checks (rules 512, 514, 516 and 519).
- **A finding** ([malware-findings.policy.ts](../backend/src/domain/policies/malware-findings.policy.ts)) is one agent, source, title and path. Parts that change on every report become placeholders before comparing: process IDs, Defender's process start time, 64-character container IDs, and the counts in rootcheck's messages. The page still shows the title and path of the newest event.
- **`findingKey`** is a SHA-256 of a version number, the source, and the title and path with placeholders. The agent is left out, so the same finding on two agents has one key but two rows. Tests pin the key for real events, because it is meant to be stored later.
- **The API** ([list-malware-findings.usecase.ts](../backend/src/application/use-cases/malware/list-malware-findings.usecase.ts)) is `GET /api/malware/findings`: the last 7 days by default, 90 at most. It reads the newest 5,000 events of each source, so a noisy source can't push out the other. `partial` says there were more; `unreadable` counts events the parser ([wazuh-malware.parsers.ts](../backend/src/infrastructure/integrations/wazuh/wazuh-malware.parsers.ts)) couldn't read. The page shows a notice for both.
- **Limits:** one read-only transaction, 5 seconds per query (then 422, as for a hunt), and 120 requests a minute per user. Not audited, like reading events. With 720,000 made-up events over 90 days, the slowest query took 0.37 s.
- **Last action** is the newest thing Defender reported doing, and whether it failed. "Seen again since" means the threat was reported after it. Rootcheck only reports, so its rows never have an action.
- **The page** keeps its filters and the open finding in the URL and shows 50 findings at a time. The drawer opens the newest raw event. With nothing found it says "No detections in this period", never that an agent is clean.

---

## 14. The audit log

Every security-relevant action is written to the `audit_logs` table, and an admin can read it back in the UI (`/audit`) or through the API (below).

### How a row gets written

- **One entry point.** Code never inserts a row itself; it calls `AuditService.record({ action, … })` ([audit.service.ts](../backend/src/infrastructure/services/audit.service.ts)). The caller says only what happened. The service fills in **who** (the signed-in user's id, name and role, copied now), **where from** (IP, user agent) and the **request id**, all read from the per-request scope (section 5), and derives the **category** from the action ([audit.ts](../backend/src/domain/constants/audit.ts) — adding an action without a category doesn't compile).
- **Secrets never get in.** Before insert, metadata is walked recursively and any key matching `password`, `token`, `secret`, `authorization` or `cookie` (any case, any depth) is replaced with `[REDACTED]` ([audit-redaction.policy.ts](../backend/src/domain/policies/audit-redaction.policy.ts)). Only keys are judged, and two safe ones (`tokenVersion`, `passwordChangedAt`) are allow-listed.
- **Who counts as the actor.** On an authenticated request, the caller. Where nobody is signed in yet (sign-in, accepting an invite, finishing a reset) the use case names the user explicitly; a failed sign-in has **no** actor, because the person is unproven. Terminal commands (`reset-admin`) are recorded as `system`.
- **The database stamps the time**, so no caller or bug can backdate a row.
- **The enrollment service writes through one function.** It has no right on `audit_logs`; it calls `enroll_record_attempt(action, outcome, pending_agent_id, ip, user_agent)` ([migration](../backend/src/infrastructure/database/migrations/1794528000000-AddEnrollAttemptAudit.ts)), which only `siemple_enroll` may execute. It is `SECURITY DEFINER` with `search_path = pg_catalog, pg_temp` and qualified table names; it accepts only the nine `agent.enroll.*` actions in [enroll-attempts.ts](../backend/src/domain/constants/enroll-attempts.ts), each with its one outcome; the IP is `inet`, the user agent is capped at 512 characters with control characters stripped; it fills the actor (`enrollment-service`) and looks the target up itself. There is no metadata parameter, so no token or hash can get in. Refusal reasons are separate actions (`refused_unknown`, `refused_expired`, `refused_already_downloaded`, `refused_connected`, `bad_request`, `unavailable`, `rate_limited`); a burst of 429s is one row per IP per window; successful status polls aren't recorded. Both services store IPv4 clients as `a.b.c.d` ([client-ip.policy.ts](../backend/src/domain/policies/client-ip.policy.ts)).

### What is recorded

| Action                                                                         | Recorded when                                                                             | Notable metadata                                                                                                                 |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `auth.login.success` / `auth.login.failure` / `auth.logout`                    | Sign-in and sign-out                                                                      | failure `reason`: unknown_account, not_activated, locked, wrong_password, disabled                                               |
| `auth.account.locked`                                                          | The failed attempt that trips the lockout (once)                                          | `lockedUntil`                                                                                                                    |
| `auth.password.change` / `auth.password.reset_request` / `auth.password.reset` | Password lifecycle                                                                        | `via`: forgot-password, admin, cli                                                                                               |
| `auth.setup_token.used`                                                        | Setup token accepted (success) or rejected (failure)                                      |                                                                                                                                  |
| `access.denied`                                                                | A signed-in user was refused a permission (403)                                           | method, path (no query string), error code                                                                                       |
| `user.invite.create` / `resend` / `revoke` / `accept`                          | Invitation lifecycle                                                                      | email, role, whether it was emailed                                                                                              |
| `user.role.change` / `user.disable` / `user.enable`                            | Role and status changes                                                                   | from / to                                                                                                                        |
| `user.update`                                                                  | Profile name or email changed                                                             | `before` / `after`                                                                                                               |
| `system.setup.completed`                                                       | First-run setup finished                                                                  | email, org name                                                                                                                  |
| `audit.export`                                                                 | The log was exported to CSV                                                               | filters used, row count                                                                                                          |
| `system.settings.changed`                                                      | Reserved: there is no settings editor yet                                                 |                                                                                                                                  |
| `agent.enroll_command.generated`                                               | An install command was generated                                                          | OS, arch, group, name (never the password)                                                                                       |
| `agent.enrollment_link.created` / `revoked` / `reissued`                       | Link lifecycle, by an admin                                                               | OS, group, Wazuh id, expiry; reissue's `kind` (`new_link` or `new_agent`)                                                        |
| `agent.enrollment_link.connected` / `expired`                                  | The sync job saw the agent connect, or expired it                                         | actor `system`                                                                                                                   |
| `agent.enroll.*` (9 actions)                                                   | The enrollment service: page opened, script downloaded, each refusal reason, rate-limited | none: only IP, user agent and the agent (see below)                                                                              |
| `agent.collection_baseline.applied`                                            | The API wrote or refreshed SIEMple's block in the `default` group's `agent.conf`          | `baselineVersion`, `previous` (absent or outdated), `adminPaths` (how many); actor `system`                                      |
| `agent.fim_scan.requested`                                                     | An admin used Scan now on an agent's Files tab                                            | the agent (target)                                                                                                               |
| `agent.fim_settings.changed`                                                   | An admin saved Settings → File integrity with a change                                    | `before` / `after` lists per OS, `added`, `removed`, `version`; target the `default` group                                       |
| `agent.removed`                                                                | An admin removed an agent (section 13.9)                                                  | the agent (target); its name, IP, OS, version, groups and status at removal, `installedWithLink`                                 |
| `alert.status.changed` / `alert.assigned` / `alert.escalated`                  | An analyst changed an alert (section 13.12)                                               | the alert (target, label `#rule on agent`); `before` / `after`                                                                   |
| `alert.note.added`                                                             | An analyst added a note                                                                   | the note's length, never its text                                                                                                |
| `alert.settings.changed`                                                       | An admin saved Settings → Alerts with a change                                            | `changedFields`, `before` / `after` of the changed settings, `version`; the token only as `telegramBot`: `replaced` or `cleared` |
| `alert.settings.notification_test`                                             | An admin sent a test notification                                                         | each channel's result (`results`); outcome failure if any channel failed                                                         |
| `alert.settings.telegram_chat_lookup`                                          | An admin looked up the chats the bot has seen                                             | `chatCount` and `source` (`typed` or `stored`); outcome failure if Telegram refused                                              |
| `alert.settings.telegram_token_check`                                          | An admin checked the saved Telegram token                                                 | `botUsername`; outcome failure if Telegram refused or could not be reached                                                       |
| `alert.settings.notifications_resent`                                          | An admin re-sent missed new-alert notifications to a channel                              | `channel`, `queued` and `skippedClosed`                                                                                          |
| `rule.created` / `rule.updated`                                                | Someone added or edited a detection rule (section 13.13)                                  | the rule (target); `before` / `after` of the whole rule, `version`                                                               |
| `rule.enabled` / `rule.disabled` / `rule.archived`                             | Someone turned a rule on or off, or archived it                                           | the rule (target); `before` / `after`, `version`                                                                                 |
| `hunt.saved` / `hunt.updated` / `hunt.deleted`                                 | Someone saved, changed or deleted a hunt (section 13.16); category `rule`                 | the hunt (target); `ownerId`, `before` / `after` of the whole hunt, private ones too                                             |
| `hunt.unshared`                                                                | Someone stopped sharing a hunt, their own or another's                                    | the hunt (target); `ownerId`, `before` / `after` of `shared`                                                                     |

`outcome` is `success`, `failure` or `denied`. A failure's reason is visible only here; the person signing in always sees the generic message. `access.denied` is written only for a signed-in user's permission refusals. Setup-pending and disabled-account 403s are not recorded: they say nothing about what a person tried to do, and would bury the log.

### Append-only

Three layers, each tested ([audit-guarantees.test.ts](../backend/tests/integration/audit-guarantees.test.ts)):

1. The repository has `insert` and reads only: no update or delete method exists.
2. A database **trigger** rejects `UPDATE`, `DELETE` and `TRUNCATE` on the table, whatever SQL is sent, including from the ORM or inside a transaction.
3. `CHECK` constraints keep `category` and `outcome` to the allowed values.

**What this does not stop:** the application connects as the role that owns the table, and an owner can disable a trigger. So this defeats bugs, injected SQL and anyone using the app's normal queries, but not someone who already has the database owner's credentials. Closing that gap needs a separate, limited runtime role (below). The one deliberate bypass in the code is the `ExtendAuditLogs` migration, which lifts the trigger inside its own transaction to rewrite old rows, then puts it back; if it fails, the rollback restores it.

### When a write fails

An audit failure **must not** take the product down, with one exception.

- **Everything except role and status changes:** `record()` catches the error, logs it (the action and target, never the metadata), and the request carries on. Signing in still works if the entry can't be written.
- **Role changes, disable and enable, and every alert, alert-settings and detection rule change** (through `insertAuditRecord` in their repositories): the audit row is written **inside the same database transaction** as the change ([user.repository.ts](../backend/src/infrastructure/database/repositories/user.repository.ts), `changeWithAdminLock`). Both commit or neither does: a permission change can never exist without its entry, and if the entry can't be written the change is refused with a 500.

Two smaller choices: a rejected setup token is recorded **after** the transaction rolls back (inside it, the entry would be undone too), and the forgot-password entry is written in the background with the email.

### Reading it back

`GET /api/audit-logs` (Admin only):

- Filters: `from`, `to`, `actorId`, `category`, `outcome`, `action` (exact), and `q` (free text over actor name, target label and action; metadata is not searched). The range may be at most **90 days**; with no dates it is the last 7 days. "Until now" is the database's clock, because that stamps the rows: another computer's clock can be behind it and would hide the newest entries. So the page sends no end time unless you choose one.
- **Keyset pagination** on `(occurred_at, id)`, newest first. The cursor carries the exact timestamp as text, microseconds included. A JavaScript `Date` holds only milliseconds, so rounding it would skip or repeat rows written in the same millisecond. Rows written while you page never cause repeats or gaps. The cursor is validated like any other input.
- `GET /api/audit-logs/:id` returns one entry.
- `GET /api/audit-logs/export?format=csv` streams the same filters in batches of 1,000, so memory stays flat. An export over **100,000 rows** is refused with a 400 asking for a narrower range, _before_ any byte is sent, rather than cut short. It is rate-limited (10 per 15 minutes) and **is itself audited** (`audit.export`, written before streaming starts, so an interrupted export is still on record).
- **CSV safety:** several columns hold text an outsider chose (the email typed into a failed login, a User-Agent). Cells starting with `=`, `+`, `-`, `@`, tab or CR get a leading apostrophe so a spreadsheet shows them as text instead of running them as formulas.

The page ([features/audit](../frontend/src/features/audit)) shows time (relative, exact on hover), actor, action in words ([actionLabels.ts](../frontend/src/features/audit/constants/actionLabels.ts)), target, outcome and IP. Range, filters, search and the open entry live in the URL, so a link reproduces the view. A failure or denial is orange; a success is neutral; red is reserved for Critical alerts.

### Not built yet

Retention (a purge job: the trigger forbids `DELETE`, so it would need a deliberate, audited bypass, and the table grows without limit until then), **tamper evidence** (a hash chain over rows would make an edit by a database owner detectable), and a separate migration and runtime database role.

---

## 15. API reference

Base URL `/api`. 🔒 = access token required. Permission = what `authorize` checks.

| Method | Path                                   | Auth   | Permission        | Use case                                                                                                                                                                                                                                                               |
| ------ | -------------------------------------- | ------ | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/setup/verify-token`                  | —      | setup pending     | VerifySetupToken                                                                                                                                                                                                                                                       |
| POST   | `/setup/complete`                      | —      | setup pending     | CompleteSetup                                                                                                                                                                                                                                                          |
| POST   | `/auth/login`                          | —      | —                 | Login                                                                                                                                                                                                                                                                  |
| POST   | `/auth/refresh`                        | cookie | —                 | RefreshSession                                                                                                                                                                                                                                                         |
| POST   | `/auth/logout`                         | cookie | —                 | Logout                                                                                                                                                                                                                                                                 |
| GET    | `/auth/me`                             | 🔒     | —                 | GetCurrentUser                                                                                                                                                                                                                                                         |
| PUT    | `/auth/profile`                        | 🔒     | —                 | UpdateProfile                                                                                                                                                                                                                                                          |
| POST   | `/auth/password`                       | 🔒     | —                 | ChangePassword                                                                                                                                                                                                                                                         |
| POST   | `/auth/email/code`                     | 🔒     | `users.manage`    | RequestEmailChange                                                                                                                                                                                                                                                     |
| POST   | `/auth/email`                          | 🔒     | `users.manage`    | ChangeEmail                                                                                                                                                                                                                                                            |
| GET    | `/auth/invite?token=`                  | —      | —                 | GetInvite                                                                                                                                                                                                                                                              |
| POST   | `/auth/invite/accept`                  | —      | —                 | AcceptInvite                                                                                                                                                                                                                                                           |
| POST   | `/auth/password-reset/request`         | —      | —                 | RequestPasswordReset                                                                                                                                                                                                                                                   |
| GET    | `/auth/password-reset?token=`          | —      | —                 | GetPasswordReset                                                                                                                                                                                                                                                       |
| POST   | `/auth/password-reset`                 | —      | —                 | ResetPassword                                                                                                                                                                                                                                                          |
| GET    | `/users`                               | 🔒     | `users.manage`    | ListUsers                                                                                                                                                                                                                                                              |
| GET    | `/users/invites`                       | 🔒     | `users.manage`    | ListPendingInvites                                                                                                                                                                                                                                                     |
| POST   | `/users/invites`                       | 🔒     | `users.manage`    | InviteUser                                                                                                                                                                                                                                                             |
| POST   | `/users/:id/invite/resend`             | 🔒     | `users.manage`    | ResendInvite                                                                                                                                                                                                                                                           |
| DELETE | `/users/:id/invite`                    | 🔒     | `users.manage`    | RevokeInvite                                                                                                                                                                                                                                                           |
| POST   | `/users/:id/password-reset`            | 🔒     | `users.manage`    | IssueResetLink                                                                                                                                                                                                                                                         |
| PATCH  | `/users/:id/role`                      | 🔒     | `users.manage`    | ChangeUserRole                                                                                                                                                                                                                                                         |
| POST   | `/users/:id/disable`                   | 🔒     | `users.manage`    | SetUserStatus                                                                                                                                                                                                                                                          |
| POST   | `/users/:id/enable`                    | 🔒     | `users.manage`    | SetUserStatus                                                                                                                                                                                                                                                          |
| GET    | `/audit-logs`                          | 🔒     | `audit.view`      | ListAuditLogs                                                                                                                                                                                                                                                          |
| GET    | `/audit-logs/export?format=csv`        | 🔒     | `audit.view`      | ExportAuditLogs                                                                                                                                                                                                                                                        |
| GET    | `/audit-logs/:id`                      | 🔒     | `audit.view`      | GetAuditLog                                                                                                                                                                                                                                                            |
| GET    | `/agents`                              | 🔒     | `agents.view`     | ListAgents (live from Wazuh for now)                                                                                                                                                                                                                                   |
| GET    | `/agents/overview`                     | 🔒     | `agents.view`     | GetAgentOverview (also needs `alerts.view`; every agent with open alerts, 24-hour events and SCA score, for the dashboard; 503 when Wazuh is down; 120 a minute per user)                                                                                              |
| GET    | `/agents/groups`                       | 🔒     | `agents.manage`   | ListAgentGroups                                                                                                                                                                                                                                                        |
| POST   | `/agents/enroll-command`               | 🔒     | `agents.manage`   | GenerateEnrollCommand (`no-store`)                                                                                                                                                                                                                                     |
| GET    | `/agents/enrollment-check`             | 🔒     | `agents.manage`   | CheckEnrollment (1 per user per 3 s)                                                                                                                                                                                                                                   |
| POST   | `/agents/enrollment-links`             | 🔒     | `agents.manage`   | CreateEnrollmentLink (`no-store`; 10 a minute per admin, shared with reissue)                                                                                                                                                                                          |
| GET    | `/agents/enrollment-links`             | 🔒     | `agents.manage`   | ListEnrollmentLinks (pending only, no secrets)                                                                                                                                                                                                                         |
| DELETE | `/agents/enrollment-links/:id`         | 🔒     | `agents.manage`   | RevokeEnrollmentLink (409 unless pending)                                                                                                                                                                                                                              |
| POST   | `/agents/enrollment-links/:id/reissue` | 🔒     | `agents.manage`   | ReissueEnrollmentLink (`no-store`; 409 when connected)                                                                                                                                                                                                                 |
| GET    | `/agents/:id`                          | 🔒     | `agents.view`     | GetAgent (404 when Wazuh has no such agent; 120 a minute per user, shared)                                                                                                                                                                                             |
| DELETE | `/agents/:id`                          | 🔒     | `agents.manage`   | RemoveAgent (audited; admins emailed; 400 for `000`, 404, 503 when Wazuh is down; 10 a minute per admin)                                                                                                                                                               |
| GET    | `/agents/:id/inventory/:section`       | 🔒     | `agents.view`     | GetAgentInventory (`limit`, `offset`, `search` on lists; cached 60 s)                                                                                                                                                                                                  |
| GET    | `/agents/:id/fim`                      | 🔒     | `agents.view`     | ListAgentFimFiles (the agent's monitored files from Wazuh; `limit` ≤ 100, `offset`, `search`, `file` for one exact path; cached 60 s)                                                                                                                                  |
| GET    | `/agents/:id/fim/last-scan`            | 🔒     | `agents.view`     | GetAgentFimScan (start and end of the last scan; no end while one runs; null before the first; never cached)                                                                                                                                                           |
| POST   | `/agents/:id/fim/scan`                 | 🔒     | `agents.manage`   | StartAgentFimScan (202; audited; 409 when the agent isn't connected; 6 a minute per user)                                                                                                                                                                              |
| GET    | `/agents/:id/fim/capabilities`         | 🔒     | `agents.view`     | GetAgentFimCapabilities (`whodata`: active, fallback or unknown; `diff`: failing, not-installed, ok or unknown; the failed change; settings cached 60 s)                                                                                                               |
| GET    | `/agents/:id/sca`                      | 🔒     | `agents.view`     | ListAgentScaPolicies (from Wazuh, cached 60 s)                                                                                                                                                                                                                         |
| GET    | `/agents/:id/sca/:policyId/checks`     | 🔒     | `agents.view`     | ListAgentScaChecks (from Wazuh; `limit` ≤ 100, `offset`, `result`, `search`, `id`)                                                                                                                                                                                     |
| GET    | `/agents/:id/sca/:policyId/history`    | 🔒     | `agents.view`     | GetScaScoreHistory (`days` 30, 90 or 365, default 90; one point a day, from SIEMple's database)                                                                                                                                                                        |
| GET    | `/events`                              | 🔒     | `alerts.view`     | ListEvents (`from`/`to` default last 24 h, max 90 days; `agentId`, `minLevel`, `ruleId`, `group`, `mitre`, `q` ≥ 3 characters; `cursor`, `limit` ≤ 200; 120 a minute per user)                                                                                         |
| GET    | `/events/:id`                          | 🔒     | `alerts.view`     | GetEvent (with the raw Wazuh alert as `raw`; 404 when gone; 400 for a non-numeric id)                                                                                                                                                                                  |
| POST   | `/hunts/search`                        | 🔒     | `alerts.view`     | SearchHunt (`conditions`, 1 to 5, as in a rule on events; `q` ≥ 3 characters; `from`/`to` default last 7 days, max 90; `cursor`, `limit` ≤ 200; unknown keys refused; 400 names each bad field; 422 when it takes too long; 30 a minute per user)                      |
| GET    | `/hunts/saved`                         | 🔒     | `alerts.view`     | ListSavedHunts (your own and the shared ones; 120 a minute per user)                                                                                                                                                                                                   |
| POST   | `/hunts/saved`                         | 🔒     | `alerts.view`     | SaveHunt (`name`, `conditions`, `q`, `range`, `shared`; 409 for a name you already use or 50 hunts; changes 60 a minute per user)                                                                                                                                      |
| PUT    | `/hunts/saved/:id`                     | 🔒     | `alerts.view`     | UpdateSavedHunt (the whole hunt; its owner only: 403 for a shared one, 404 for a private one)                                                                                                                                                                          |
| DELETE | `/hunts/saved/:id`                     | 🔒     | `alerts.view`     | DeleteSavedHunt (its owner only, for good)                                                                                                                                                                                                                             |
| POST   | `/hunts/saved/:id/unshare`             | 🔒     | `alerts.view`     | UnshareSavedHunt (its owner, or `rules.edit` for a shared one)                                                                                                                                                                                                         |
| GET    | `/fim/changes`                         | 🔒     | `alerts.view`     | ListFimChanges (`from`/`to` like events; `agentId`, `change` added/modified/deleted, `path` exact or `folder`, not both; `cursor`, `limit` ≤ 200; 120 a minute per user)                                                                                               |
| GET    | `/fim/changes/:id`                     | 🔒     | `alerts.view`     | GetFimChange (before, after, diff, who, and the raw alert; 404 for an event that isn't a file change)                                                                                                                                                                  |
| GET    | `/malware/findings`                    | 🔒     | `alerts.view`     | ListMalwareFindings (`from`/`to` default last 7 days, max 90; `agentId`; `source` rootkit or defender; returns `findings`, `partial` and `unreadable`; 422 when it takes too long; 120 a minute per user)                                                              |
| GET    | `/alerts`                              | 🔒     | `alerts.view`     | ListAlerts (`status[]`, open by default; `severity[]`; `agentId`; `rule`, a detection rule; one of `assigneeId`, `mine`, `unassigned`; `escalated`; `from`/`to` on `last_seen`, default 30 days, max 90; `cursor`, `limit` ≤ 100; reads 120 a minute per user, shared) |
| GET    | `/alerts/mitre`                        | 🔒     | `alerts.view`     | CountAlertTechniques (alerts per MITRE technique, same filters as the list)                                                                                                                                                                                            |
| GET    | `/alerts/summary`                      | 🔒     | `alerts.view`     | GetAlertSummary (open alerts by severity, for the KPI row)                                                                                                                                                                                                             |
| GET    | `/alerts/assignees`                    | 🔒     | `alerts.triage`   | ListAlertAssignees (active users who can triage, and whether they can work escalated alerts)                                                                                                                                                                           |
| GET    | `/alerts/:id`                          | 🔒     | `alerts.view`     | GetAlert (the alert, its notes and the first page of linked events; 404)                                                                                                                                                                                               |
| GET    | `/alerts/:id/events`                   | 🔒     | `alerts.view`     | ListAlertEvents (newest first, `cursor`, `limit` ≤ 100; an aged-out event is marked expired)                                                                                                                                                                           |
| GET    | `/alerts/:id/history`                  | 🔒     | `alerts.view`     | GetAlertHistory (that alert's audit entries only, newest first, at most 200)                                                                                                                                                                                           |
| PATCH  | `/alerts/:id/status`                   | 🔒     | `alerts.triage`   | ChangeAlertStatus (`{status, version}`; + `alerts.close_fp` for false positive, + `alerts.work_escalated` when escalated; 409 for a disallowed move or a stale version; writes 60 a minute per user, shared)                                                           |
| PATCH  | `/alerts/:id/assignee`                 | 🔒     | `alerts.triage`   | AssignAlert (`{assigneeId \| null, version}`; + `alerts.work_escalated` when escalated; 400 for a user who can't take it)                                                                                                                                              |
| POST   | `/alerts/:id/escalate`                 | 🔒     | `alerts.triage`   | EscalateAlert (`{version}`; 409 when closed or already escalated)                                                                                                                                                                                                      |
| POST   | `/alerts/:id/notes`                    | 🔒     | `alerts.triage`   | AddAlertNote (`{body}`, 1–4000 characters; + `alerts.work_escalated` when escalated; 409 past 500 notes)                                                                                                                                                               |
| GET    | `/rules`                               | 🔒     | `alerts.view`     | ListDetectionRules (`archived`, default false; each with `recentAlerts`, raised in the last 24 hours; `lastError` only with `rules.edit`; reads 120 a minute per user)                                                                                                 |
| GET    | `/rules/mitre`                         | 🔒     | `alerts.view`     | GetRuleCoverage (per MITRE technique: SIEMple's rules, and how many Wazuh rules raise alerts or record events only; still 200 when Wazuh is down, with `wazuhAvailable: false`; same limit as the other reads)                                                         |
| GET    | `/rules/:id`                           | 🔒     | `alerts.view`     | GetDetectionRule (archived ones too; 404)                                                                                                                                                                                                                              |
| POST   | `/rules`                               | 🔒     | `rules.edit`      | CreateDetectionRule (off unless `enabled: true`; + `audit.view` for the audit source; 400 names each bad field; 409 for a taken name or 100 rules; writes 60 a minute per user)                                                                                        |
| POST   | `/rules/preview`                       | 🔒     | `rules.edit`      | PreviewDetectionRule (the same body as creating, without `enabled`; saves nothing; + `audit.view` for any audit rule; 422 when it takes too long; 10 a minute per user)                                                                                                |
| PUT    | `/rules/:id`                           | 🔒     | `rules.edit`      | UpdateDetectionRule (the whole rule and `version`; + `audit.view` for a custom audit rule; 409 for a stale version, a locked field or an archived rule)                                                                                                                |
| POST   | `/rules/:id/enable`                    | 🔒     | `rules.edit`      | SetDetectionRuleEnabled (`{version}`; starts at the newest row; no change when already on)                                                                                                                                                                             |
| POST   | `/rules/:id/disable`                   | 🔒     | `rules.edit`      | SetDetectionRuleEnabled (`{version}`)                                                                                                                                                                                                                                  |
| POST   | `/rules/:id/archive`                   | 🔒     | `rules.edit`      | ArchiveDetectionRule (`{version}`; permanent; + `audit.view` for a custom audit rule; 409 for a built-in rule)                                                                                                                                                         |
| GET    | `/settings/file-integrity`             | 🔒     | `agents.manage`   | GetFimSettings (the admin lists, SIEMple's own paths read-only, the version)                                                                                                                                                                                           |
| PUT    | `/settings/file-integrity`             | 🔒     | `agents.manage`   | UpdateFimSettings (with the version it started from; 400 names each bad path; 409 when changed elsewhere; audited; rewrites `agent.conf`; 10 a minute per admin)                                                                                                       |
| GET    | `/settings/email`                      | 🔒     | `settings.manage` | GetEmailSettings (never the password)                                                                                                                                                                                                                                  |
| PUT    | `/settings/email`                      | 🔒     | `settings.manage` | UpdateEmailSettings (409 when `.env` manages email)                                                                                                                                                                                                                    |
| POST   | `/settings/email/test`                 | 🔒     | `settings.manage` | TestEmailSettings (5 a minute per admin)                                                                                                                                                                                                                               |
| GET    | `/settings/alerts`                     | 🔒     | `settings.manage` | GetAlertSettings (`telegramTokenSet`, never the token; whether encryption and email are available)                                                                                                                                                                     |
| PUT    | `/settings/alerts`                     | 🔒     | `settings.manage` | UpdateAlertSettings (all settings and `version`; `telegramToken` left out keeps it, `""` removes it; 400 for a channel turned on without what it needs; 409 on a stale version; 10 a minute per admin)                                                                 |
| POST   | `/settings/alerts/test`                | 🔒     | `settings.manage` | TestAlertNotifications (`{results: [{channel, ok, error}]}`; 409 when no channel is on; audited; 5 per 15 minutes per admin)                                                                                                                                           |
| DELETE | `/settings/email`                      | 🔒     | `settings.manage` | DisableEmailSettings                                                                                                                                                                                                                                                   |
| GET    | `/health`                              | —      | —                 | Database ping; never blocked by setup                                                                                                                                                                                                                                  |
| GET    | `/api/health`                          | —      | —                 | Container healthcheck (see below)                                                                                                                                                                                                                                      |

`/health` has no `/api` prefix. `/api/health` is what Docker and the installer poll: it pings Postgres, and Redis too when `NODE_ENV=production` (in development the in-memory cache stands in), each with a 2-second timeout. It answers only `200 {"status":"ok"}` or `503 {"status":"unavailable"}`, never which part failed, because it's public ([health-check.service.ts](../backend/src/infrastructure/services/health-check.service.ts)).

Until setup is complete, every `/api` route except `/setup/*` and `/health` answers `403 { code: "SETUP_REQUIRED" }`; afterwards `/setup/*` answers 404.

**The enrollment service** (HTTPS on 8443, no sign-in; the token is the only credential):

| Method | Path                          | Answers                                                                                                                                                      |
| ------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/e/:token`                   | The page (fresh, downloaded or connected state)                                                                                                              |
| GET    | `/e/:token/script?os=&arch=`  | The `.sh` or `.ps1`, once, as an attachment; `400` for a bad `os`/`arch` before the link is touched; `503` (link not used up) when the script can't be built |
| GET    | `/e/:token/status`            | `{"status":"pending"}` or `{"status":"connected"}` until expiry                                                                                              |
| GET    | `/e/assets/enroll.css`, `.js` | The page's stylesheet and script                                                                                                                             |
| GET    | `/enroll/health`              | `200` / `503`, for the container healthcheck                                                                                                                 |

Every link that can't be used, and every unknown route, gets the same `404 {"message":"This link is not valid."}`; over a budget, `429` with a fixed body.

---

## 16. Frontend architecture

- **Routing** ([App.tsx](../frontend/src/app/App.tsx)): public `/login`, `/setup`, `/accept-invite`, `/forgot-password`, `/reset-password`; everything else inside `ProtectedRoute`, which takes an optional `permission` (e.g. `/users` needs `users.manage`). Guards are for user experience; the backend enforces every rule.
- **Setup redirect:** [api.ts](../frontend/src/services/api.ts) sends any `SETUP_REQUIRED` response to `/setup`, so an operator never needs to know the URL.
- **State** ([authStore.ts](../frontend/src/features/auth/store/authStore.ts)): the user (with `permissions`), `isAuthenticated`, and a startup `restoreSession()` that trades the refresh cookie for an access token.
- **Token refresh:** a 401 triggers one shared refresh call, then a retry.
- **Permissions:** `can(user, permission)` and `homePathFor(user)` in [permissions.ts](../frontend/src/features/auth/utils/permissions.ts). `/` opens the dashboard for users with `agents.view` and `alerts.view` (every role), otherwise Users or Profile.
- **Links without email:** [LinkDeliveryDetails](../frontend/src/components/common/LinkDeliveryDetails.tsx) shows "emailed" or a copy box, for invites and reset links alike.
- **Dialogs over drawers:** [dialogStack.ts](../frontend/src/components/ui/dialogStack.ts) keeps one list of what is open, shared by `Modal` and `Drawer`, so Escape closes only the top one. Closing a `Modal` returns the focus to what opened it.

---

## 17. Testing

```bash
cd backend
npm run db:up            # (repository root) Postgres + Redis in Docker, including the siemple_test database
npm test                 # unit + integration (integration needs TEST_DATABASE_URL and TEST_REDIS_URL)
npm run typecheck:tests  # tests use the same strict TypeScript as the app
npm run migration:check  # models and migrated schema match
```

- **Unit tests** ([tests/unit](../backend/tests/unit)) use in-memory fakes: the permission matrix, `authorize`/`authenticate`, the session re-check, admin guards, token hashing and lifetimes, invite delivery, login auditing and hash upgrades, bcrypt cost, settings rules.
- **Integration tests** ([tests/integration](../backend/tests/integration)) run the real app against a **real Postgres** that [database.ts](../backend/tests/helpers/database.ts) drops and rebuilds from the migrations (a fresh install every file). They refuse to run unless `TEST_DATABASE_URL` is set and differs from `DATABASE_URL`. [setup-env.ts](../backend/tests/setup-env.ts) also points the app at `TEST_REDIS_URL` (e.g. `redis://127.0.0.1:6379/15`, never `REDIS_URL`), so sessions and refresh tokens run on a real Redis; [redis-cache.test.ts](../backend/tests/integration/redis-cache.test.ts) fails without it. The in-memory fallback is covered by [redis-cache.fallback.test.ts](../backend/tests/unit/redis-cache.fallback.test.ts).
- **Tests never send email:** [setup-env.ts](../backend/tests/setup-env.ts) blanks the email settings, so links always come back in responses.

The audit log's guarantees are tested at the database, not just in code: [audit-guarantees.test.ts](../backend/tests/integration/audit-guarantees.test.ts) proves `UPDATE`, `DELETE` and `TRUNCATE` are rejected (and the rows are byte-identical afterwards), and makes audit inserts fail for real to prove that sign-in and 403s survive a failed write while a role change is rolled back. [audit-api.test.ts](../backend/tests/integration/audit-api.test.ts) covers paging over rows with identical timestamps, every filter, validation, access control and the CSV export; [audit-events.test.ts](../backend/tests/integration/audit-events.test.ts) and [audit-trail.test.ts](../backend/tests/integration/audit-trail.test.ts) cover what each event records and that simultaneous requests keep their own actor and request id.

The concurrency guarantees each have a test: setup ([setup-race.test.ts](../backend/tests/integration/setup-race.test.ts), 10 simultaneous requests → exactly one admin), single-use invite and reset links (two simultaneous submissions → exactly one succeeds), and the last-admin lock ([admin-race.test.ts](../backend/tests/integration/admin-race.test.ts), which calls the use case directly so only the lock can decide).

Locally, `npm run check` and `npm run check:full` run the same steps as CI in one command; see [ENGINEERING_GATES.md](ENGINEERING_GATES.md).

**In CI** ([tests.yml](../.github/workflows/tests.yml)), five checks run on every pull request:

| Check         | Runs                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------- |
| `backend`     | `verify-standards.cjs`, ESLint, types (tests included), unit tests                       |
| `integration` | The migrations on an empty Postgres 16, `migration:check`, then the integration tests    |
| `frontend`    | ESLint, build, tests                                                                     |
| `format`      | `prettier --check .`                                                                     |
| `security`    | secretlint, Semgrep (with `.semgrep/sql.yml`), `npm audit --omit=dev --audit-level=high` |

- [mutation.yml](../.github/workflows/mutation.yml) runs the Stryker mutation tests every Monday and on demand.
- [docker.yml](../.github/workflows/docker.yml) runs the same four on `main` and on release tags, and publishes no image unless they pass.
- They need no secrets and no `backend/.env`. The database is kept in memory; the integration job also runs a `redis:7-alpine` service for `TEST_REDIS_URL`.
- Nothing is retried. A test that fails now and then has a cause worth finding.
- To run the integration tests the same way on your machine, use a throwaway database: `docker run --rm -p 127.0.0.1:55434:5432 --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD=test postgres:16-alpine`, with `TEST_DATABASE_URL=postgres://postgres:test@127.0.0.1:55434/postgres`, plus `docker run --rm -p 127.0.0.1:56379:6379 redis:7-alpine` with `TEST_REDIS_URL=redis://127.0.0.1:56379/15`. In Git Bash, put `MSYS_NO_PATHCONV=1` in front of the `docker` command.

---

## 18. Operating an install

Customers install with Docker; [INSTALL.md](../INSTALL.md) is their manual. This section is how it's built.

```text
browser ──► web (nginx) ──► api (Node) ──► postgres, redis
            serves the React build,       migrate: one-shot job that applies
            proxies /api and /grafana/    migrations before api starts
                 └──► grafana ──► loki ◄── alloy ◄── docker-socket-proxy (read-only) ◄── Docker

agents ──► wazuh-manager (1514 events, 1515 enrollment) ◄── api (Wazuh API on 55000, internal)

link opener ──► enroll (8443, own TLS) ──► postgres only (internal enroll-db network)
```

| Piece                                                     | What it does                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [backend/Dockerfile](../backend/Dockerfile)               | Multi-stage `node:24-alpine`: compiles TypeScript, installs production dependencies only, runs as the `node` user. The same image runs the API and `node dist/cli/migrate.js`.                                                                                                                                                                                                      |
| [frontend/Dockerfile](../frontend/Dockerfile)             | Builds the Vite bundle, serves it from `nginx:1.30-alpine`                                                                                                                                                                                                                                                                                                                          |
| [frontend/nginx/](../frontend/nginx)                      | SPA fallback, caching (hashed assets forever, `index.html` never), CSP and other security headers, gzip, the `/api` and `/grafana/` proxies (Grafana keeps its own CSP)                                                                                                                                                                                                             |
| [grafana/](../grafana)                                    | The `siemple-grafana` image: Grafana 13 with the Loki data source, the SIEMple Health dashboard and Logs Drilldown built in; sign-up, anonymous access and calls home are off                                                                                                                                                                                                       |
| [docker-compose.yml](../docker-compose.yml)               | The install: postgres, redis, migrate, api, web, enroll, wazuh-manager, loki, alloy, grafana, and Caddy for HTTPS under the `https` profile. Only web (or Caddy), the agent ports 1514/1515 and enroll's 8443 are published. Settings come from `.env` ([.env.example](../.env.example)).                                                                                           |
| [backend/Dockerfile.enroll](../backend/Dockerfile.enroll) | The `siemple-enroll` image: built from the same sources as the API, runs `dist/enroll/server.js` as uid 10001, with the page's assets; HTTPS healthcheck                                                                                                                                                                                                                            |
| [install.sh](../install.sh)                               | `install`, `update`, `backup`, `restore`, `status`, `token`, `enroll-cert [--renew]`, `uninstall [--purge]`; downloads a GitHub release's files into `/opt/siemple`. Creates the enrollment certificate (needs `openssl`) and generates every secret. Backups always add the Wazuh manager's agents and keys (`-wazuh.tar.gz`), and the Loki and Grafana volumes unless `--no-logs` |
| [docker.yml](../.github/workflows/docker.yml)             | Builds the api, web and grafana images and scans them with Trivy on every PR, and checks the inline Alloy config; publishes amd64 + arm64 images to GHCR on `main` and on `v*` tags; attaches the install files to the release                                                                                                                                                      |
| [docker-compose.dev.yml](../docker-compose.dev.yml)       | Development only: Postgres (`localhost:5433`, with `siemple_test`) and Redis for `npm run dev` (`npm run db:up` / `db:down`)                                                                                                                                                                                                                                                        |

**Adding agents.** Agents → Add agent either generates an install command (Windows PowerShell, DEB, RPM) or sends an enrollment link (section 13.8). Both are built by the pure builders in [shared/agent-install/](../backend/src/shared/agent-install) (`enroll-command.ts`, `install-script.ts`, `one-liner.ts`, `tls-pin.ts`), which import neither `env.config` nor the DI container, so the API and the enrollment service share them (a test walks their imports to keep it so). The package URLs live only in [wazuh-packages.ts](../backend/src/shared/agent-install/wazuh-packages.ts). The API reaches the manager through the `IAgentManager` port ([wazuh-agent-manager.ts](../backend/src/infrastructure/integrations/wazuh/wazuh-agent-manager.ts), [wazuh-api.client.ts](../backend/src/infrastructure/integrations/wazuh/wazuh-api.client.ts)); tests bind a fake, so CI never needs Wazuh.

- **The manager** is `wazuh/wazuh-manager:4.14.10`, manager only. A script the image runs before Wazuh starts (`wazuh-siemple-init` in the compose file) turns on the enrollment password (`authd.pass` from `WAZUH_ENROLLMENT_PASSWORD`), turns off the indexer and filebeat (SIEMple runs neither), and replaces the API's default certificate (`CN=wazuh.com`, `localhost` only) with one for `wazuh-manager` signed by a private CA. The CA key is discarded; only `ca.crt` reaches the api, read-only, as `WAZUH_API_CA_FILE`.
- **Commands carry the secret.** Names and groups must match `^[A-Za-z0-9._-]{1,64}$` and are rejected, never cleaned; every value is single-quoted for its shell. The response is `no-store`, the UI masks it until revealed, and the audit row `agent.enroll_command.generated` holds OS, arch, group and name, never the password. The agent version is the manager's, so an agent is never newer.
- **Linux installs** use `apt-get install` / `dnf install` on the downloaded package, so dependencies come along (`dpkg -i` left minimal systems half-installed).

**The enrollment service** (`enroll`) is the only component reached by machines outside SIEMple other than agents:

- **Networks:** `enroll-db` (`internal: true`, shared only with Postgres) and `enroll-public` (only `enroll`, so 8443 can be published: Docker can't publish from an internal network). It can't reach api, redis, the Wazuh manager or anything else.
- **Environment:** `ENROLL_DATABASE_URL` (as `siemple_enroll`), `ENROLL_KEY_SECRET` (shared with api only), `WAZUH_PUBLIC_ADDRESS`, `ENROLL_PUBLIC_URL`, the TLS file paths and `ENROLL_RATE_LIMIT_*`. No JWT, Redis, SMTP or Wazuh credentials.
- **Certificate:** `install.sh` creates `/opt/siemple/enroll-tls/` (P-256, 825 days, `cert.pem` 644, `key.pem` 600 owned by uid 10001); `enroll` mounts the folder read-only, `api` mounts `cert.pem` alone to report its fingerprint. Never replaced by `update`; `enroll-cert --renew` replaces it and recreates both. Not in backups.
- **Client IPs:** enroll is reached directly (no proxy, `trust proxy` off). It reads its default gateway from `/proc/net/route` and warns once when requests come from it, which is what Docker Desktop does for published ports.

**Two log flows, and only two.** Security events come from Wazuh agents into SIEMple's own pipeline: the manager's alerts are stored by the ingest service in Postgres and shown on the Events page (section 13.10); the alert queue (section 13.12) and SIEMple's own rules (section 13.13) read them from there. That flow is separate and never touches Loki. The ingest service logs one status line a minute, so with the monitoring profile on, **Agent event ingest stopped** (critical, no status line for 10 minutes), **Agent events can't be stored** and **Agent event ingest falling behind** (warnings) cover it, and the Uptime dashboard shows it running and how many events it stores a minute. The second flow is SIEMple's health: Alloy reads the logs of this compose project's containers through the Docker API and sends them to Loki, and Grafana shows the SIEMple Health dashboard (request rate, 5xx rate, p95 latency by route, log volume by service, recent errors). Nothing else moves logs: there is no ingest API, syslog receiver or remote agent.

- **The Docker API, through a read-only proxy.** Reading `/var/lib/docker/containers` failed on Docker Desktop (the path resolves in the WSL distro, not Docker's VM), so Alloy uses `discovery.docker` + `loki.source.docker`, filtered on the `com.docker.compose.project` label. It talks to `tecnativa/docker-socket-proxy` (pinned), the only container with the socket: GET on `/containers` and `/networks` (discovery needs both), no POST, on the internal `docker-api` network shared only with Alloy. GET on containers still includes inspect (environment variables) and archive, so the proxy limits damage to reading, not to nothing; the raw socket would be root on the host. Alloy runs as the image's `alloy` user with every capability dropped, on the `alloy-state` volume. The proxy closes idle connections after 10 minutes; Alloy reopens a quiet container's stream without losing lines.
- **Four labels:** `project`, `service`, `level` (from the API's JSON, else guessed from `level=`, `[error]`, `ERROR:`…) and `env`. Request ids, user ids, IPs and paths stay in the line; Loki's own `service_name` and detected-level labels are switched off.
- **Dropped in Alloy:** both lines of the setup-token banner and successful health checks.
- **Updates:** `install.sh update` downloads the release files, then runs the new release's own script (`finish-update`), which recreates Loki and Alloy (compose doesn't notice an inline config change on its own) and starts the stack. If only Grafana is still starting after 240 s (its first start migrates SQLite, now in WAL mode), the install finishes with a warning.
- **Loki** keeps 14 days (`LOKI_RETENTION`) on the `loki-data` volume; neither Loki nor Alloy publishes a port. Loki's image has no shell, so it has no Docker healthcheck; Alloy's healthcheck asks its own `/-/ready` through bash's `/dev/tcp`.
- **Development:** `docker-compose.dev.yml` has no Loki, Alloy or Grafana, because `npm run dev` runs the API on the host. `npm run stack:up` runs the whole thing.

**Start order.** Postgres and Redis must be healthy, then `migrate` must exit 0, then the API starts; web waits for the API's healthcheck (`/api/health`, section 15). A failed migration leaves the old schema in place and the API stopped. The API also retries the database for about two minutes at boot, and Redis forever, so a slow start or a Docker restart after a reboot doesn't need a human.

**Client IPs.** nginx overwrites `X-Forwarded-For` with the address it sees and the API trusts exactly one proxy (`TRUST_PROXY=1`), so a client can't forge the IP in the audit log. Behind Caddy, nginx takes the client IP from Caddy's header, but only for connections from the Caddy container (`TRUSTED_PROXY=caddy`, [40-siemple-real-ip.sh](../frontend/nginx/40-siemple-real-ip.sh)).

**Cookies.** The refresh cookie is `Secure` only when `APP_URL` starts with `https://`. Tying it to `NODE_ENV` instead would make browsers drop it on a plain-HTTP LAN install and sign everyone out on every reload.

**Setup token.** Only its hash is stored, so a lost token can't be shown again. Until setup is complete, every start issues a new one and prints it as a fixed line (`==== SIEMple setup token: … ====`); `install.sh token` runs [setup-token.ts](../backend/src/cli/setup-token.ts) inside the API container.

**Releasing.** Push a tag `vX.Y.Z`: CI publishes images tagged `X.Y.Z`, `X.Y` and `latest`, then attaches `docker-compose.yml`, `env.example` and `install.sh` to the GitHub release (GitHub renames uploads that start with a dot). A tag with a hyphen (`v1.3.0-rc.1`) is a pre-release and never becomes `latest`.

Running the code directly, without Docker:

| Task                 | How                                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Configure            | Copy [backend/.env.example](../backend/.env.example) to `.env`                                                                                                   |
| First start          | `npm run dev` (or `start`): runs migrations, prints the setup token banner                                                                                       |
| Lost the setup token | `npm run setup-token` (only while setup is pending)                                                                                                              |
| Upgrade              | Deploy the new code and restart: pending migrations run on start                                                                                                 |
| Admin locked out     | `npm run reset-admin -- admin@acme.com` → open the printed link (30 min, once). In Docker: `docker compose exec api node dist/cli/reset-admin.js admin@acme.com` |
| Behind nginx/Traefik | Set `TRUST_PROXY` (e.g. `1`) so audit IPs are real                                                                                                               |
| No mail server       | Leave `SMTP_HOST` empty: admins get copy-link boxes; "forgot password" sends nothing                                                                             |
| Migrations by hand   | `npm run migration:run` / `migration:revert` / `migration:show`                                                                                                  |
| More or less logging | `LOG_LEVEL=debug` (or `warn`, `error`…); logs are JSON lines on stdout                                                                                           |

### Logging

The backend logs with **pino** ([logger.ts](../backend/src/infrastructure/logging/logger.ts)) to stdout: one JSON object per line in production, with `timestamp` and `level` as a word (`"warn"`), which Alloy collects (above); coloured readable lines when `NODE_ENV=development` (via `pino-pretty`, a dev dependency); nothing during tests.

- **Application code** depends on the `ILogger` port ([logger.interface.ts](../backend/src/application/interfaces/services/logger.interface.ts)), injected as `TYPES.Logger`; `logger.child({ module: 'email' })` tags entries. Pino itself stays in infrastructure.
- **Requests** get one flat line each from `pino-http` ([http-logger.ts](../backend/src/infrastructure/logging/http-logger.ts)): `requestId`, `method`, `route`, `status`, `durationMs`, plus `ip` and `userAgent`. `route` is the template (`/api/users/:id`), never the raw URL; a request that fails in a router's middleware before reaching a route is logged as `/api/users/*`, and one that matches nothing as `unmatched`. Lines logged while handling a request carry its `requestId`. A well-formed `X-Request-Id` from the proxy is reused, so proxy and app logs line up. `/health` and `/api/health` are not logged (Docker polls the latter every few seconds). 4xx logs as `warn`, 5xx as `error`.
- **Unhandled errors** are logged by the error handler through `req.log`, so the stack carries the request id.
- **Secrets stay out:** request headers, cookies and bodies are never logged; query strings are dropped (invite and reset links carry `?token=`); and fields named `password`, `token`, `refreshToken`, `link`… are replaced with `[REDACTED]` as a second line of defence. [logging.test.ts](../backend/tests/unit/logging.test.ts) checks that a login password, cookies, the `Authorization` header and a setup token never reach the output.
- **Plain console output on purpose:** the setup-token banner (the one place a raw token is printed, for a person; Alloy drops it, so it never reaches Loki), the CLI commands, and the invalid-config message (printed before the logger exists).

The audit log is something else: a permanent, database-backed record of security events for admins. Logs are for operating and debugging the server.

---

## 19. What changed from the SaaS design

| Before (multi-tenant SaaS)                                                     | Now (self-hosted)                                            | Why                                                     |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------- |
| Super admin creates companies; each has an org admin                           | One organization per install; admins invite people           | The customer runs the server; there is no vendor tenant |
| `companies` table, `organization_id` on users, company checks in login/refresh | Gone (migration `RemoveTenancy`)                             | Nothing left to scope                                   |
| Super admin registers on an open route                                         | Setup token printed to the server log                        | Proves server access before anyone can become admin     |
| Roles `super_admin` / `org_admin` / `analyst`, checked by name                 | `admin` / `t2_analyst` / `t1_analyst`, checked by permission | SOC tiers; one map instead of scattered checks          |
| JWT trusted for 15 minutes                                                     | User re-checked on every request                             | Disable and demotion take effect at once                |
| Activation link + temporary password in Redis                                  | Single-use invite link in Postgres                           | One secret; survives Redis restarts                     |
| Forgot password: emailed 6-digit code → reset token                            | Emailed or admin-issued reset link                           | Works without email via the admin                       |
| Change password needs an emailed code                                          | Current password only                                        | Works on installs without email                         |
| Email required (Gmail)                                                         | Email optional (any SMTP)                                    | Many self-hosted servers have no mail                   |
| `synchronize: true`, no migrations                                             | Migrations only, run on start                                | Safe, repeatable upgrades on customers' data            |
| No audit log                                                                   | Append-only audit log                                        | Who did what, provably                                  |
| bcrypt cost 10                                                                 | Cost 12, old hashes upgraded at sign-in                      | Current guidance, no forced resets                      |

---

## 20. Likely review questions

**How can two people both complete setup?** They can't. Completing setup locks the single settings row (`FOR UPDATE`) and re-checks everything under the lock; the second request waits and then sees setup done. The race test sends ten at once.

**Why is the setup token hashed if it's printed anyway?** The printed copy is the only one. A database dump or backup can't be used to finish setup.

**Why SHA-256 for tokens but bcrypt for passwords?** Tokens are 256 random bits — unguessable, so a fast hash loses nothing. Passwords are short and human-chosen, so the hash must be slow.

**How is a link used only once?** One conditional `UPDATE … WHERE used_at IS NULL AND expires_at > now`; the code checks it changed exactly one row. Postgres serializes the two updates on the row.

**Why re-check the user on every request instead of trusting the JWT?** So disabling someone or changing their role takes effect immediately. It costs one primary-key lookup per request, which is negligible at a single organization's scale.

**What stops two admins demoting each other into zero admins?** A transaction-scoped advisory lock taken by every admin-affecting change, with the active-admin count read inside it (section 7). Over HTTP the loser may instead be stopped earlier by the per-request role check (403) — both outcomes are safe, and both are tested.

**Why can't an admin demote themselves?** It's almost always a mistake made mid-session; another admin must do it.

**What happens without email?** Invites and admin reset links come back in the API response with a copy box; "forgot password" sends nothing (and says to ask an admin); verification codes for email change fail with a clear 503.

**Can the audit log be edited?** Not through the app (no update or delete method exists) and not by SQL sent through the app's connection: a trigger rejects update, delete and truncate, and a test proves it. But the app's database role owns the table, and an owner can disable a trigger, so someone holding the database owner's credentials could still alter history. A separate limited runtime role and a hash chain over the rows are the next steps (section 21).

**Why is the audit row part of the transaction for a role change but not for a login?** A permission change without its record is a hole in the log, so those two commit together or not at all. A login that fails because an audit insert failed would lock everyone out over a logging fault, so for everything else the failure is logged and the request carries on.

**Why does the audit cursor carry the timestamp as text?** The database stores microseconds and JavaScript dates hold milliseconds. Rounding would make two rows from the same millisecond skip or repeat across a page boundary.

**Why do migrations run before the app starts?** So a customer upgrades by pulling new images and restarting. In Docker a separate one-shot `migrate` container applies them and the API starts only if it exits successfully; without Docker the server applies them itself on start. Each migration runs in a transaction; a failure stops start-up before any request is served.

**Why does "forgot password" do its work in the background?** Issuing a link and talking to the mail server take time only for real accounts; doing it before answering would let anyone time the response to learn which emails exist.

**Why is there no "save anyway" when someone else changed a rule?** It would undo their change without either person noticing. If a colleague raised a threshold from 5 to 9 while you fixed the description, saving your copy would put the 5 back. So the form lists what they changed, keeps what you typed so you can copy it, and lets you save only on top of their version.

**Why does turning a rule off ask first, when it can be turned on again?** The switch can be undone; the gap can't. A rule starts at the newest row when it is turned on, so an attack that began and ended while it was off never raises an alert. The switch is also one click in a list. Turning a rule on loses nothing, so it doesn't ask.

**Why are a rule's type, source and grouping locked once it exists?** The engine finds a rule's alerts by the rule and the value it grouped on. If the grouping changed from agent to user, a user named `001` could join the open alert of agent `001`. The source decides what the cursor is, an event id or an audit time, so another one has no place to continue from. The type decides what a closed alert means: a threshold rule never counts its events again, while a match rule counts nothing. To change any of them, archive the rule and create a new one; the old alerts keep pointing at the rule that raised them.

**Why is a hunt a POST when it changes nothing?** Its conditions are a nested list, which a query string can't carry cleanly. The body gets the same checks as a rule's conditions, and the page keeps the hunt in its own address, so links still work.

**Why does a hunt use the rule engine's conditions but not its query?** Sharing the conditions means a hunt and a rule read "source IP is one of" the same way. The engine's query also drops events that have no value to group by, such as one without a source IP. That is right for counting per source and wrong for a search, which would hide events without saying so.

**Why doesn't a link with an invalid condition run without it?** Every condition narrows the search. Leaving one out finds more events, and the reader would take them for the results of the hunt they were sent. So the page fills in what is valid, says that something is missing and waits for Search.

**Why is there no total on a hunt?** A page of results can stop at the first 50 matches. A total has to read every match in up to 90 days, which would be the slowest part of each search.

**Why does a rule made from a hunt start grouped by agent, when a new rule starts with source IP?** A rule leaves out events that have no value to group by. A file change has no source IP, so a hunt for file changes would become a rule that never fires. Every event has an agent, so nothing the hunt found is left out. It matters because the grouping is locked once the rule exists.

**Why can a hunt with text still become a rule?** Its conditions are usually the point, and the text only narrowed what was being read. Refusing would mean typing them again. So the form says that the rule can match more, and "Test on last 7 days" shows how much.

**Why does someone else's private hunt answer 404 and not 403?** A 403 would confirm that the hunt exists. The same answer as for a made-up id tells nothing. A shared hunt answers 403, because the person can see it anyway.

**Why can Tier 2 stop sharing a hunt, but not delete it?** The team list needs someone to tidy it, also after its author has left. Taking a hunt off the list does that, and nobody loses their work.

**Why can't a saved hunt keep fixed dates?** They always mean the same days, whose events are deleted after `EVENTS_RETENTION_DAYS` (90 by default); from then on the hunt finds nothing. A hunt is saved to be asked again, so its range counts back from the moment it is opened.

**Why does the Malware page have no table of its own?** Everything it shows is already in `security_events`, and the slowest query took 0.37 s in the measurement above. A second copy would need its own writer, retention and backfill, and could disagree with the events.

**Why is the agent left out of `findingKey`?** The key names what was found, not where. A decision about a finding, such as "this is a false alarm", can then apply to every agent that reports it. Rows are still grouped by agent and key, so two agents never share one.

**Why choose Defender events by event ID and not by Wazuh rule?** One Windows event can match different rules: after repeated detections Wazuh's composite rules 62104 and 62105 replace the usual one. The event ID is Microsoft's and stays the same.

**Why replace numbers only in known places?** Replacing every number would merge findings that differ, such as port 80 and port 81, or two numbered files. An unknown changing number only splits a finding into more rows, which is visible; a wrong merge would hide one.

**Why does the page never say "clean"?** It knows only what was reported and stored. An agent that is offline, has Defender turned off or runs a rootkit that hides from rootcheck looks the same as one without malware.

---

## 21. Known limitations and next steps

| Item                                          | Detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Audit log never expires                       | No retention job yet; the trigger forbids `DELETE`, so a purge needs a deliberate, audited bypass                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Audit log isn't tamper-evident                | A database owner could disable the trigger; a hash chain would make an edit detectable                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Same database role migrates and runs          | Needed to lift the trigger in a migration; a limited runtime role would make the log truly append-only                                                                                                                                                                                                                                                                                                                                                                                                            |
| Audit export is held in browser memory        | Bounded by the 100,000-row cap; true streaming to disk would need a different download path                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Few settings are editable                     | `settings.manage` covers Settings → Email and Settings → Alerts, and `agents.manage` Settings → File integrity; org name, base URL and time zone in the UI would use `settings.manage` too                                                                                                                                                                                                                                                                                                                        |
| Rate limits are per process                   | `express-rate-limit` keeps counts in memory; fine for one server, needs a shared store for several                                                                                                                                                                                                                                                                                                                                                                                                                |
| Redis fallback loses sessions on restart      | Production should require Redis                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Accepting an invite isn't one transaction     | The link is spent, then the user saved; a crash in between burns the link (resend fixes it)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Most audit writes follow the change           | Role and status changes, and alert, alert-settings, detection rule and saved hunt changes, share its transaction; for other actions a failed write is logged, so the action stands without its entry                                                                                                                                                                                                                                                                                                              |
| Email delivery is untested end to end         | Tests always run without email by design; check a real invite by hand                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Grafana has its own sign-in                   | One admin account from `.env`; signing in to Grafana with a SIEMple account (OAuth) would remove the second login                                                                                                                                                                                                                                                                                                                                                                                                 |
| Grafana image carries upstream CVEs           | All in Grafana's own Go binaries and bundled plugins; fixed only by new Grafana releases (Trivy reports them without blocking)                                                                                                                                                                                                                                                                                                                                                                                    |
| Loki has no Docker healthcheck                | Its image has no shell or HTTP client; it shows as running, and Alloy and Grafana retry until it is ready                                                                                                                                                                                                                                                                                                                                                                                                         |
| Baseline collection gaps                      | Logins on Linux come from the agent's own configuration: the journal, or the log files that existed when the agent was installed. A host without a running journal whose `auth.log` or `secure` appeared later collects no logins; add the file to the group's `agent.conf`, outside SIEMple's block. The Windows channels are untested until a Windows agent is in the lab                                                                                                                                       |
| Missing baseline files log an error           | A Linux agent logs `(1103) Could not open file` once per start for each listed file it doesn't have; Wazuh's `os=` condition can't tell Debian from RHEL hosts                                                                                                                                                                                                                                                                                                                                                    |
| First ingest start reads today only           | Alerts in days Wazuh rotated before SIEMple was installed are not imported                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Agents list reads Wazuh live                  | `GET /api/agents` asks the manager each time; the only sync job keeps `pending_agents` current, not the `agents` table                                                                                                                                                                                                                                                                                                                                                                                            |
| SCA scores cover 500 agents at most           | The job reads one agent list of up to 500, the newest first, and logs a warning when it is full; older agents beyond it are not saved                                                                                                                                                                                                                                                                                                                                                                             |
| SCA scores can be 15 minutes old              | More after a restart: the lock of the last run is still held, so the run at start may be skipped and the next one is 15 minutes later                                                                                                                                                                                                                                                                                                                                                                             |
| Windows enrollment script untested on Windows | The `.ps1` (MSI install, `client.keys` with an Administrators-only ACL, `WazuhSvc`) and the PowerShell certificate pin follow the Wazuh 4.14 docs and are checked as text; deb and rpm were verified end to end. Run the lab checklist on a Windows VM                                                                                                                                                                                                                                                            |
| Enrollment limits are per process             | The enrollment service keeps its per-IP counters in memory; fine for its one container                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Docker Desktop hides client IPs               | All enrollment clients share one budget and one audit IP there; Linux Docker Engine for real deployments                                                                                                                                                                                                                                                                                                                                                                                                          |
| Pending links don't survive a server move     | Their keys are encrypted with that server's `ENROLL_KEY_SECRET`; reissue them after restoring elsewhere                                                                                                                                                                                                                                                                                                                                                                                                           |
| Removed agents can come back                  | An agent installed with the install command keeps the enrollment password, so after removal it registers again by itself on port 1515 as a new ID with the same name unless it's uninstalled first; the dialog and email warn about it (section 13.9). Next: enroll every agent through links and turn password enrollment off at the manager (`<auth><use_password>`); until then, rotating `WAZUH_ENROLLMENT_PASSWORD` stops it but breaks pending command installs. Agents from one-time links can't come back |
| Removal is one agent at a time                | No bulk removal, and nothing removes agents that stay disconnected; a Wazuh success followed by a database failure leaves the agent gone without its audit entry (logged)                                                                                                                                                                                                                                                                                                                                         |
| Inventory is as fresh as Wazuh's last scan    | Syscollector rescans about once an hour, and the page adds up to a minute of cache; there's no history of what changed between scans                                                                                                                                                                                                                                                                                                                                                                              |
| Detail page not yet opened on a Windows agent | Windows parsing is tested against real Windows 11 replies, and the page was checked live with Ubuntu and Rocky agents; lab checklist section 11 covers Windows                                                                                                                                                                                                                                                                                                                                                    |
| File integrity untested on Windows            | The Windows part of the baseline (startup folders, scheduled tasks, `hosts`, registry Run keys, the `C:\Users\*` and `HKEY_USERS\*` wildcards, whodata, the UpdateOrchestrator ignore) and the Files tab notices on Windows paths follow the Wazuh 4.14 docs and source; Linux was checked on Ubuntu and Rocky agents. Lab checklist section 13                                                                                                                                                                   |
| Linux whodata needs auditd                    | Without it changes are still seen in real time, but "who did it" is empty, and the agent's Files tab says so; SIEMple doesn't install auditd. The fallback was checked on agents without auditd; an agent with whodata working (`check_whodata` in its live settings) hasn't been seen in the lab yet                                                                                                                                                                                                             |
| Linux diffs need the diff program             | Minimal images may lack it (`diffutils`): the change arrives without its lines and the agent logs error 6714, which the API can't read. The Files tab warns from what arrives, or early from the package list, which misses a `diff` installed outside the package manager                                                                                                                                                                                                                                        |
| New watched folders wait for a scan           | A listed folder that doesn't exist when the agent starts (a new user's `.ssh`, `/var/spool/cron` before cron is installed) is watched from the next scan or Scan now; files inside already-watched folders are seen at once                                                                                                                                                                                                                                                                                       |
| Registry changes are seen at scans only       | Wazuh can't watch the registry live. Windows agents scan hourly (SIEMple baseline version 4; a scan took about a minute on a Windows 11 agent, measured), Linux agents every 12 hours; Scan now forces one for anything urgent. Sysmon's registry events, where Sysmon is installed, arrive at once                                                                                                                                                                                                               |
| SIEMple's FIM paths can't be removed          | Admins add watched and ignored paths in Settings → File integrity, but SIEMple's own stay; ignores are plain paths (no patterns) and can't cover a persistence path; admin paths get no diffs. One list for all agents in the `default` group, not per agent or group. An admin's own `<agent_config>` outside SIEMple's block still works                                                                                                                                                                        |
| Files tab notices look back 30 days           | The diff notice judges the newest config change in the last 30 days (up to 200 changes); an agent with many other changes, or none in that time, falls back to the package list. Whodata is judged only from the baseline's own paths                                                                                                                                                                                                                                                                             |
| Unreadable FIM alerts are left out            | A FIM alert of a shape the parser doesn't know is skipped on the File integrity page (still on the Events page), so a page can hold fewer rows than asked                                                                                                                                                                                                                                                                                                                                                         |
| Bursts of changes are throttled by Wazuh      | An agent sends at most 50 FIM alerts a second by default; a package upgrade touching thousands of files reaches SIEMple over minutes                                                                                                                                                                                                                                                                                                                                                                              |
| Alert cursor assumes one ingest writer        | The creation job reads events by id; that is safe only while one process inserts events, committing in order. A second writer would need a different cursor                                                                                                                                                                                                                                                                                                                                                       |
| Alerts trail events                           | The creation job runs every 5 seconds, and notifications go out on a 10-second tick; a failing channel is retried after 1, 5 and 15 minutes, then given up                                                                                                                                                                                                                                                                                                                                                        |
| A reconnecting agent can look like an attack  | `event_time` is when the manager received an event, not when it happened. An agent that was offline sends its backlog at once, so failures spread over hours get times bunched together and can falsely reach a detection rule's threshold. The original time is only in the raw event (for Windows, `systemTime`)                                                                                                                                                                                                |
| Late events can miss a threshold rule         | A threshold rule ignores events up to the last one of its newest closed alert for the same source, so events stored out of order from before that are not counted. Match rules are not affected                                                                                                                                                                                                                                                                                                                   |
| Rule conditions match technique ids exactly   | In a detection rule, MITRE technique `T1110` doesn't match an event tagged `T1110.001`. Wazuh tags its SSH rules 5710 and 5760 with the sub-technique, so such a rule must name `T1110.001`                                                                                                                                                                                                                                                                                                                       |
| Testing a rule gives an estimate              | Live rules read events in small batches, and analysts close alerts in between, so the real number can differ. The test looks back 7 days, at 50,000 matches at most                                                                                                                                                                                                                                                                                                                                               |
| Hunts search recorded events only             | Wazuh records matches of its rules at level 3 and above (section 13.10), so a hunt that finds nothing doesn't prove that nothing happened. Events older than `EVENTS_RETENTION_DAYS` are gone too                                                                                                                                                                                                                                                                                                                 |
| Hunt conditions match exactly                 | Upper and lower case count, and technique ids match as in rules: `T1110` doesn't find `T1110.001`. The text search ignores case                                                                                                                                                                                                                                                                                                                                                                                   |
| Hunts cover nine fields                       | Those of a rule on events. Other parts of an event, such as a process name, can only be found with the text search, and only if they are in the log line                                                                                                                                                                                                                                                                                                                                                          |
| A hunt is part of the address                 | User names and IP addresses in it reach the browser history and the web server's access log                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Rules can't search text                       | A rule made from a hunt keeps its conditions but not its text or time range, so it can match more than the hunt found. The form says so                                                                                                                                                                                                                                                                                                                                                                           |
| Private hunts are in the audit log            | Administrators can read their name and contents there. "Private" hides a hunt from the team, not from the audit log                                                                                                                                                                                                                                                                                                                                                                                               |
| No malware finding proves nothing             | The page shows what Defender and rootcheck reported and Wazuh recorded. Other antivirus products are not read, and events older than `EVENTS_RETENTION_DAYS` are gone                                                                                                                                                                                                                                                                                                                                             |
| Rootkit checks can give false alarms          | Files in Docker containers and edited hosts files are common ones. Containers give a row per file. There is no way yet to mark a finding as a false alarm                                                                                                                                                                                                                                                                                                                                                         |
| Wazuh 5.0 ends rootcheck signatures           | From version 5.0, Rootcheck no longer looks for rootkit files and trojans by signature, nor checks policies (Wazuh 5.0 documentation). Those findings stop after an upgrade; SIEMple runs Wazuh 4.14                                                                                                                                                                                                                                                                                                              |
| Some Defender events are untested             | Only 1116 and 1117 were tested with real events. 1006, 1007, 1008, 1009, 1015, 1118 and 1119 are assumed to use the same field names; if not, they are counted as unreadable                                                                                                                                                                                                                                                                                                                                      |
| One Defender threat can take several rows     | Its path includes the download address, so the same file from two addresses is two findings. Upper and lower case count too                                                                                                                                                                                                                                                                                                                                                                                       |
| Malware counts are for the period             | "First seen" and the event count cover the chosen time range only, and at most the newest 5,000 events of each source                                                                                                                                                                                                                                                                                                                                                                                             |
| Unsaved rule changes can be lost              | The form asks before it is closed, and the browser before the tab is closed or reloaded. Following a link in the app or using Back doesn't ask: `BrowserRouter` can't block navigation, and moving to a data router is a separate change                                                                                                                                                                                                                                                                          |
| Alerts are never deleted                      | No retention for `alerts` or `alert_notes` yet; their linked events still age out with `EVENTS_RETENTION_DAYS` and show as expired                                                                                                                                                                                                                                                                                                                                                                                |
| Notifications are kept 90 days                | `alert_notifications` rows that are sent or failed are removed once a day when older than `ALERT_NOTIFICATION_RETENTION_DAYS` (default 90), in batches of 5,000 under the lock `lock:alert-notification-cleanup`. Pending rows are never removed. The Delivery panel only looks at the last 24 hours                                                                                                                                                                                                              |
| Escalation can't be undone                    | One way for now; an escalated alert can be resolved or closed by Tier 2 or an admin                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Severity is stored on the alert               | Changing the bands later needs a migration that recomputes it; a threshold change applies to new events only                                                                                                                                                                                                                                                                                                                                                                                                      |
| Telegram needs a route out                    | The API container must reach `api.telegram.org`; real delivery is checked by hand (lab checklist section 15), tests use a fake client                                                                                                                                                                                                                                                                                                                                                                             |
| Job locks follow the cache                    | The creation, detection rule and notification locks use Redis, or the in-memory fallback, which only works for a single API process                                                                                                                                                                                                                                                                                                                                                                               |
