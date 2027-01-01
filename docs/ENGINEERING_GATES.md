# Engineering gates

Five practices keep SIEMple's code honest. Each one is a check that fails, not a habit someone has to
remember: it runs on your machine through `npm run check`, in CI on every pull request, and at the
end of every Claude Code turn that changed files.

## The five practices

| #   | Practice                         | What enforces it                                                               | Why                                                                                                                                 |
| --- | -------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Fuzz the parsers and policies    | fast-check properties in [backend/tests/unit/fuzz](../backend/tests/unit/fuzz) | Wazuh alerts, rule conditions and audit data are untrusted input. Examples test what we thought of; properties find what we didn't. |
| 2   | Mutation-test the policies       | Stryker, [stryker.config.mjs](../backend/stryker.config.mjs), break under 88%  | A line covered by a test isn't a line checked by one. A surviving mutant is a change no test notices.                               |
| 3   | One test per critical rule       | [CRITICAL_RULES.md](CRITICAL_RULES.md), the layer-boundary test, ESLint errors | Security and data rules must fail a test when broken, not depend on a reviewer noticing.                                            |
| 4   | One command, with security scans | [scripts/check.mjs](../scripts/check.mjs): secretlint, Semgrep, `npm audit`    | The same steps locally and in CI, so "it passed on my machine" means it passes.                                                     |
| 5   | The gate runs before a turn ends | The Claude Code Stop hook, [check-gate.mjs](../.claude/hooks/check-gate.mjs)   | Work handed back is work that passes. Failures go back to the agent to fix, up to three times.                                      |

## How to run

| Command              | Runs                                                                                                                                                                                                | Time     |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `npm run check`      | Prettier, `verify-standards.cjs`, ESLint (both packages), backend types with tests, backend unit and fuzz tests, secret scan. If `frontend/` changed since `main`: its build and the changed tests. | ~1–2 min |
| `npm run check:full` | All of the above with every frontend test, plus integration tests and `migration:check`, the Semgrep code scan, `npm audit --omit=dev --audit-level=high` in both packages, and mutation tests.     | ~11 min  |

- Run `npm run check` while you work, and `npm run check:full` before you open a pull request.
- `check:full` needs Docker running (for Semgrep), and `TEST_DATABASE_URL` and `TEST_REDIS_URL`
  pointing at a throwaway Postgres database and Redis database (section 17 of the
  [project guide](PROJECT_GUIDE.md)). Without either, the step fails; it
  never skips.
- `--only=<step>,<step>` runs named steps, e.g. `node scripts/check.mjs --full --only=code-scan`.
- Each step prints one line with its time. Only the output of failed steps is shown.

**In CI:** [tests.yml](../.github/workflows/tests.yml) runs the backend, integration, frontend and
format checks plus a `security` job (secret scan, code scan, audit) on every pull request.
[mutation.yml](../.github/workflows/mutation.yml) runs the mutation tests every Monday and on demand.

## When a check fails

1. **Read the failing step's output.** It is the only output printed.
2. **Fix the cause.** A failing test means the code is wrong or the test found a case nobody thought
   of; find out which.
3. **Rerun the one step** with `--only=<step>`, then the whole `npm run check`.

| Step                  | Usual cause                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------------------- |
| `format`              | Run `npx prettier --write <file>`                                                                               |
| `standards`, `lint:*` | `any`, `console.*`, an interface without `I`, a floating promise in a fuzz test                                 |
| `test:backend-unit`   | A fuzz property failing prints its smallest counterexample: turn it into a plain test, then fix the code        |
| `secrets`             | A real-looking secret. Test tokens belong in the fake-secret fixture files only                                 |
| `code-scan`           | SQL built from strings or from request input: use bound parameters (`$1`)                                       |
| `audit:*`             | A production dependency with a known high or critical issue: upgrade it                                         |
| `mutation`            | The score fell under 88%: the report in `backend/reports/mutation/` lists surviving mutants; add tests for them |

## Never weaken a check

A check is never made to pass by weakening it. Not allowed, without the owner's written approval in
the pull request:

- skipping, deleting or `.only`-ing a test, or loosening an assertion;
- lowering a threshold (Stryker `break`, a fuzz run count, a timeout raised to hide slowness);
- `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, or `any` to silence the compiler;
- a new entry in `.secretlintignore`, `.semgrepignore` or `.gitignore` to hide a file from a scan, or an audit exception.

If a check is wrong, say so and fix the check in its own commit, with the reason.

## Stop after three attempts

If the same check still fails after three honest attempts, stop. Write down what fails, what you
tried and your best guess at the cause, and hand it over. The Stop hook enforces this for Claude
Code: after the third failed retry it ends the turn with the gate's output, and later turns show
"The quality gate is still RED" until the tree changes and the gate passes.

## The Stop hook

[.claude/settings.json](../.claude/settings.json) registers two hooks:

- **SessionStart** (`check-gate.mjs baseline`) records a fingerprint of the tree (HEAD, tracked
  changes, untracked files), so a turn that only talks skips the gate.
- **Stop** (`check-gate.mjs`) runs `npm run check` when the tree changed. On failure it sends the
  last 8,000 characters of output back (exit code 2) and counts a retry; after three it stops the
  turn. State lives per session in `.claude/state/`, which git ignores.
