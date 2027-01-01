# SIEMple

Self-hosted, single-organization SIEM on Wazuh. Node 24 + TypeScript (strict, run by `tsx`),
Express 5, Inversify 8, TypeORM 1 with raw SQL for event data, PostgreSQL, Redis (in-memory
fallback), Zod 4, Pino. Frontend: React 19, Vite, Tailwind 4, Zustand. Tests: Vitest, Supertest,
fast-check, Stryker. Windows is a first-class dev machine: scripts are plain Node, no bash or make.

## Commands

| Command                                      | What                                                           |
| -------------------------------------------- | -------------------------------------------------------------- |
| `npm run check`                              | The gate: format, standards, lint, types, unit + fuzz, secrets |
| `npm run check:full`                         | Before a PR: + all tests, integration, scans, audit, mutation  |
| `node scripts/check.mjs --only=lint:backend` | One step                                                       |
| `npm run db:up`                              | Postgres + Redis in Docker (dev and `siemple_test`)            |
| `cd backend && npx vitest run tests/unit/x`  | One test file                                                  |
| `cd backend && npm run test:mutation`        | Stryker on the policies and parsers (~4 min)                   |
| `cd backend && npm run migration:check`      | Models match the migrated schema                               |

Integration tests and `check:full` need `TEST_DATABASE_URL` and `TEST_REDIS_URL` (throwaway, never
`DATABASE_URL` / `REDIS_URL`); `check:full` also needs Docker for Semgrep.

## Layers (backend/src)

- `domain/`: entities, enums, policies, errors, constants (incl. DI tokens in `constants/types.ts`).
  Imports only the domain, no packages.
- `application/`: use cases, interfaces (ports), types. Never imports infrastructure or presentation.
- `infrastructure/`: repositories, migrations, services, jobs, integrations, DI bindings.
- `presentation/`: routes, controllers, middlewares, Zod validators. Never imports infrastructure.
- `ingest/` and `enroll/` are separate services with their own least-privilege database roles.

`tests/unit/layer-boundaries.test.ts` enforces the import rules. Permissions are checked at the
route (`authorize`) and again in the use case (`assertPermission`). Every change is audited.

## Per change

1. Read the code you will touch and the matching section of `docs/PROJECT_GUIDE.md`.
2. Write the test first when fixing a bug; it must fail before the fix.
3. Parsers, policies and query builders get fast-check properties in `tests/unit/fuzz/`
   (return or await `fc.assert`; lint catches a floating one).
4. A new security or data rule gets a test and a row in `docs/CRITICAL_RULES.md` in the same commit.
5. Changed a policy or parser? Run `npm run test:mutation` and cover surviving mutants.
6. New tables only through migrations; run `migration:check`.
7. `npm run check` must pass. The Stop hook runs it at the end of every turn that changed files.
8. Conventional Commits; scopes: auth, audit, agents, api, db, ui, ingest, deps, ci, security,
   docker. No attribution trailers.

## Never weaken a check

No skipped or deleted tests, loosened assertions, lowered thresholds, `eslint-disable`,
`@ts-ignore`, `any`, or new scanner ignores. If one seems justified, stop and ask.
If the same check fails after 3 attempts, stop: report what fails, what you tried and your best
guess at the cause.

## Also

- Secrets: never print, log or commit them. Test tokens come from the fake-secret fixtures
  (`backend/tests/helpers/fake-secrets.ts`, `frontend/src/test/fake-secrets.ts`).
- Comments: one line, only for a non-obvious why.
- Logging goes through `ILogger` (Pino); `console.*` only in `src/cli/`.

## More

- docs/PROJECT_GUIDE.md: architecture, tables, security model, API, testing
- docs/ENGINEERING_GATES.md: the checks, what to do when one fails
- docs/CRITICAL_RULES.md: each critical rule and the test that guards it
- .agents/rules/standards.md: file and naming conventions
