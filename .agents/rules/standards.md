# SIEMple Development Standards

You are working on SIEMple, a self-hosted, single-organization SIEM built on Wazuh: a Node.js +
TypeScript + Express 5 backend, a React 19 + Vite + Tailwind 4 frontend, PostgreSQL, and Redis with an
in-memory fallback. Sign-in is local (email and password, bcrypt, JWT access tokens and refresh
sessions); roles are admin, t2 and t1, mapped to named permissions. When generating code:

- Put every file in the folder and under the name pattern defined here. Never invent a new top-level folder.
- Respect the dependency rule (§1). If a change would make domain or application import from
  infrastructure or presentation, stop and restructure.
- For a new backend feature, follow the checklist in §10.
- No `any`, no `console.*` outside `src/cli/`, no hard-coded user-facing strings, no secrets with fallback defaults.
- If an instruction here conflicts with existing code, follow the code, and mention the conflict.

The full picture (tables, security model, API) is in [docs/PROJECT_GUIDE.md](../../docs/PROJECT_GUIDE.md);
the checks are in [docs/ENGINEERING_GATES.md](../../docs/ENGINEERING_GATES.md).

## 1. Architecture: Clean Architecture, layer-first

| Layer          | May import                         | Must not import                                       |
| -------------- | ---------------------------------- | ----------------------------------------------------- |
| domain         | only the domain                    | any other layer, any npm package                      |
| application    | domain                             | infrastructure, presentation, Express, TypeORM, Redis |
| infrastructure | application (ports), domain        | presentation                                          |
| presentation   | application (ports, types), domain | infrastructure (repositories, models, services)       |

- [layer-boundaries.test.ts](../../backend/tests/unit/layer-boundaries.test.ts) enforces these rules.
- Folders are layer-first, then feature subfolders inside each layer (`use-cases/alerts/`, `dtos/alerts/`).
- Dependency injection: **Inversify**. Tokens are `Symbol.for('<Name>')` entries of `TYPES` in
  `src/domain/constants/types.ts`; bindings live in `src/infrastructure/di/index.ts`; the container
  (`defaultScope: 'Singleton'`) is in `di/container.ts`. Classes are `@injectable()` and take
  `@inject(TYPES.X)` constructor parameters typed by interface.
- Composition roots: `server.ts`, `enroll/server.ts`, `ingest/`, and the `cli/` commands.

## 2. Backend folder structure (`backend/`)

```text
backend/
├── src/
│   ├── server.ts, app.ts            # start-up; Express app, middleware, routes, errorHandler last
│   ├── config/env.config.ts         # Zod-validated env; logs through Pino and exits if invalid
│   ├── cli/                         # setup-token, reset-admin, seed, migrate (console allowed)
│   ├── ingest/                      # ingest service: Wazuh alerts.json → security_events
│   ├── enroll/                      # enrollment service (own entry, own DB role)
│   ├── domain/
│   │   ├── entities/                # <entity>.entity.ts: classes with behaviour
│   │   ├── enums/                   # PascalCase.ts: enums, AppErrorCode, ErrorMessage, SuccessMessage
│   │   ├── policies/                # <topic>.policy.ts: pure rules (permissions, grouping, severity…)
│   │   ├── constants/               # <topic>.ts; types.ts holds the DI tokens
│   │   ├── types/                   # domain shapes
│   │   └── errors/                  # AppError, DomainError
│   ├── application/
│   │   ├── use-cases/<feature>/     # <verb>-<entity>.usecase.ts, or <feature>.usecases.ts for a group
│   │   ├── use-cases/shared/        # assertPermission, session building
│   │   ├── interfaces/repositories/ # <entity>.repository.interface.ts
│   │   ├── interfaces/services/     # <capability>.interface.ts
│   │   ├── interfaces/use-cases/    # <feature>.interface.ts
│   │   ├── dtos/<feature>/          # request and response shapes
│   │   └── types/use-case/          # <feature>.types.ts
│   ├── infrastructure/
│   │   ├── database/models/         # <entity>.model.ts: TypeORM tables
│   │   ├── database/migrations/     # <timestamp>-<Name>.ts: every schema change
│   │   ├── database/repositories/   # <entity>.repository.ts
│   │   ├── database/mappers/        # <entity>.mapper.ts: row ↔ domain
│   │   ├── database/queries/        # <topic>.query.ts: pure SQL builders (EXPLAIN-tested)
│   │   ├── services/                # <vendor>-<capability>.service.ts (bcrypt-hash, pino-logger…)
│   │   ├── integrations/            # wazuh/, telegram/
│   │   ├── jobs/                    # <name>.job.ts: locked, periodic
│   │   ├── logging/, redis/, context/
│   │   └── di/                      # container.ts, index.ts
│   ├── presentation/
│   │   ├── routes/                  # <feature>.routes.ts exporting <feature>Routes(controller, auth)
│   │   ├── controllers/             # <feature>.controller.ts
│   │   ├── validators/              # <feature>.schema.ts (Zod)
│   │   ├── middlewares/             # auth, validate, catch-async, errorHandler…
│   │   └── http/                    # ApiResponse, rate limiters, cookie and request helpers
│   └── shared/                      # framework-free helpers shared by services
└── tests/
    ├── unit/                        # <subject>.test.ts; fuzz/ holds fast-check properties
    ├── integration/                 # real app, real Postgres (TEST_DATABASE_URL)
    ├── helpers/, fixtures/
    └── setup-env.ts
```

## 3. Naming

| Thing                 | Convention                                            | Example                                           |
| --------------------- | ----------------------------------------------------- | ------------------------------------------------- |
| Files                 | kebab-case with a role suffix; enums PascalCase.ts    | `alert-grouping.policy.ts`, `AlertStatus.ts`      |
| Interfaces            | `I` + PascalCase (`verify-standards.cjs` enforces it) | `IUserRepository`, `ILogger`                      |
| Use case class        | `<Verb><Entity>UseCase`                               | `ChangeUserRoleUseCase`                           |
| Repository class      | `<Technology><Entity>Repository`                      | `TypeOrmUserRepository`                           |
| Service class         | `<Vendor><Capability>Service`                         | `BcryptHashService`                               |
| DI token              | `TYPES.<Name>` = `Symbol.for('<Name>')`               | `TYPES.UserRepository`                            |
| Zod schema            | camelCase + `Schema`                                  | `changeRoleSchema`                                |
| Enum name / members   | PascalCase / UPPER_SNAKE with lowercase string values | `AlertStatus.FALSE_POSITIVE = 'false_positive'`   |
| Messages              | `ErrorMessage` / `SuccessMessage` const objects       | `ErrorMessage.TOO_MANY_ALERT_CHANGES`             |
| Constants             | UPPER_SNAKE                                           | `MAX_RETRIES`                                     |
| Booleans              | is/has/can/should prefix                              | `isActive`                                        |
| DB tables / columns   | snake_case, tables plural                             | `alert_notes.created_at`                          |
| Domain and DTO fields | camelCase                                             | `createdAt`                                       |
| URL paths             | kebab-case, plural resources, `:camelCaseId` params   | `/api/settings/alerts`, `/api/users/:userId/role` |
| Permissions           | `<area>.<action>`                                     | `alerts.work_escalated`                           |
| Audit actions         | `<area>.<object>.<verb past tense>`                   | `alert.status.changed`                            |

## 4. Domain rules

- Pure TypeScript, no packages. Rules that decide something live in `policies/` as pure functions.
- State changes are methods on the entity, not property writes in use cases.
- Fixed value sets are enums in `domain/enums/`; user-facing text is in `ErrorMessage` / `SuccessMessage`.
- Expected failures throw `new AppError(AppErrorCode.X, ErrorMessage.Y)`; the HTTP status comes from
  the code's entry in `errorHandler`. Rule violations inside entities throw `DomainError`.

## 5. Application rules

- One class per action, `execute(input)`, injected by interface; a `*.usecases.ts` file may group
  small related use cases of one feature.
- No Express types, no TypeORM, no `process.env`.
- Check permissions again in the use case with `assertPermission`, even when the route did.
- Every change writes an audit record (`insertAuditRecord` in the same transaction for writes that
  must not happen unaudited).
- Side effects (email, Telegram, Wazuh) go through a service interface.

## 6. Infrastructure rules

- PostgreSQL: parameterised queries only (`$1`), never SQL built from strings; Semgrep
  (`.semgrep/sql.yml`) fails the gate on it. Schema changes only through migrations; `migration:check`
  must pass.
- UUID primary keys, `created_at`/`updated_at` timestamptz. Event data (`security_events`,
  `alert_events`) is raw SQL without TypeORM models.
- Optimistic concurrency uses a `version` column and a conditional `UPDATE … WHERE version = $n`;
  no row back means 404 or 409.
- Secrets at rest are encrypted with `TYPES.SecretCipher` (AES-GCM). Errors from integrations are
  rebuilt without tokens or URLs that hold them.
- Jobs take a lock so they run once across replicas, and call use cases, not repositories.

## 7. Presentation rules

- Routes: one router function per feature. Order: `authMiddleware` → `authorize(Permission.X)` →
  rate limiter → `validate(schema)` → controller handler.
- Controllers: read validated input → call one use case → `res.status(s).json(new ApiResponse(s, data, message))`.
  Handlers are wrapped in `catchAsync`. No business logic.
- Validation: Zod at the request boundary.
- Response envelope: `{ statusCode, success, message, data, code? }`.
- One `errorHandler`, registered last in `app.ts`. Never send stack traces.

## 8. Config, logging, security

- `config/env.config.ts` parses `process.env` with Zod at boot and exits on failure. No fallbacks for secrets.
- Logging: `ILogger` (`TYPES.Logger`) implemented with Pino. `console.*` is a lint error outside `src/cli/`.
- Never log, return or store (in plaintext) a password, token or key.
- Cookies: httpOnly, secure in production. Rate-limit sign-in and other sensitive routes; helmet and CORS are set in `app.ts`.

## 9. Frontend (`frontend/src`)

- Feature-first: `features/<feature>/` with `api/`, `components/`, `hooks/`, `pages/`, `types/`,
  `utils/` and an `index.ts`. Shared building blocks in `components/ui/` and `components/common/`.
- App shell and routing in `app/` (`router.tsx`, `layout/`). Session state is a Zustand store in
  `features/auth/store/`; page data comes from feature hooks.
- `can(user, permission)` hides what a user can't do; the API still checks every call.
- `apiErrorMessage` in `lib/errors.ts`; severity colours in one map (`lib/severity.ts`).
- Render untrusted strings as text. No `any`.
- Tests sit next to the code as `<Name>.test.tsx`; network calls go through MSW (`src/test/server.ts`).

## 10. Tooling, CI, git

- Prettier in both packages: 2 spaces, single quotes, semicolons, trailing commas, width 100.
- ESLint: `no-explicit-any` and `no-console` are errors; fuzz tests also forbid floating promises.
- `npm run check` before every commit, `npm run check:full` before a pull request (see ENGINEERING_GATES).
- CI ([tests.yml](../../.github/workflows/tests.yml)): backend, integration, frontend, format and
  security (secrets, Semgrep, `npm audit`); mutation tests weekly ([mutation.yml](../../.github/workflows/mutation.yml)).
- Commits: Conventional Commits; commitlint allows the scopes auth, audit, agents, api, db, ui,
  ingest, deps, ci, security, docker. Branches: `feat/<short-desc>`, `fix/…`, `chore/…`.

## 11. Checklist: adding a backend feature

1. `domain/enums/` and `ErrorMessage` / `SuccessMessage` / `AppErrorCode` keys; `AuditAction` entries
2. `domain/policies/<topic>.policy.ts` for the rules, with unit and fuzz tests
3. `infrastructure/database/migrations/` + `models/<entity>.model.ts`; `migration:check`
4. `application/interfaces/repositories/<entity>.repository.interface.ts` → `infrastructure/database/repositories/<entity>.repository.ts`
5. `application/types/use-case/<feature>.types.ts` and `dtos/<feature>/`
6. `application/interfaces/use-cases/<feature>.interface.ts` → `application/use-cases/<feature>/…`
7. Tokens in `domain/constants/types.ts`, bindings in `infrastructure/di/index.ts`
8. `presentation/validators/<feature>.schema.ts`, `controllers/<feature>.controller.ts`,
   `routes/<feature>.routes.ts` → mount in `app.ts`; map new error codes in `errorHandler`
9. Tests: unit (fakes), integration (every route × role, audit rows), and a row in
   `docs/CRITICAL_RULES.md` for every new security or data rule
10. Document it in `docs/PROJECT_GUIDE.md` (routes in section 15)

Before finishing any change: no layer-rule violation · no `any` / `console` · strings from message
constants · permission checked at route and use case · change audited · Zod on every route input ·
new env vars in `.env.example` · `npm run check` passes.
