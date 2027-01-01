// The quality gate. npm run check (every turn, through the Stop hook) or npm run check:full (before
// a PR). Runs every step, prints one line each with its time, then the output of the ones that
// failed. Tools run as `node <their JS entry>`, since Windows can't spawn .cmd shims without a shell.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Vitest loads itself twice when a Windows drive letter is lowercase, as CLAUDE_PROJECT_DIR can be.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..').replace(/^[a-z]:/, (drive) =>
  drive.toUpperCase(),
);
const BACKEND = join(ROOT, 'backend');
const FRONTEND = join(ROOT, 'frontend');
const FULL = process.argv.includes('--full');
// jsdom tests time out at 5 s when one worker per core starves them; half the cores is also faster.
const FRONTEND_WORKERS = `--maxWorkers=${Math.max(1, Math.floor(availableParallelism() / 2))}`;
const SEMGREP_IMAGE =
  'semgrep/semgrep:1.190.0@sha256:7addb2e70ff1a67e571b3b5ace219c6148b3cb0ba533008a6e1cf5d6ef164402';
// Registry packs, fetched at each run, can change without a commit here. Without a Semgrep login
// they hold no rule that catches SQL built from strings in TypeScript, hence our own.
const SEMGREP_RULES = [
  'p/typescript',
  'p/nodejs',
  'p/sql-injection',
  'p/secrets',
  '.semgrep/sql.yml',
];

const git = (...args) =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).trim();

// Tracked files and new ones git doesn't ignore: what a commit would hold.
const projectFiles = () =>
  git('ls-files', '--cached', '--others', '--exclude-standard', '-z')
    .split('\0')
    .filter((file) => file && existsSync(join(ROOT, file)));

const importFrom = async (dir, name) => {
  const path = createRequire(join(dir, 'package.json')).resolve(name);
  const module = await import(pathToFileURL(path).href);
  return module.default ?? module;
};

const run = (command, args, { cwd = ROOT, env = {} } = {}) =>
  new Promise((resolve) => {
    let output = '';
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, FORCE_COLOR: '0', ...env },
      windowsHide: true,
    });
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => resolve({ ok: false, output: `${output}${error.message}\n` }));
    child.on('close', (code) => resolve({ ok: code === 0, output }));
  });

const node = (cwd, entry, args = [], env = {}) =>
  run(process.execPath, [join(cwd, 'node_modules', ...entry.split('/')), ...args], { cwd, env });

// Runs the steps in order, stopping at the first failure.
const serial =
  (...steps) =>
  async () => {
    let output = '';
    for (const step of steps) {
      const result = await step();
      output += result.output;
      if (!result.ok) return { ok: false, output };
    }
    return { ok: true, output };
  };

const fail = (message) => async () => ({ ok: false, output: `${message}\n` });

// npm has no JS entry on PATH, so find the one next to this node.
const npmCli = () => {
  const candidates = [
    process.env.npm_execpath,
    join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  return candidates.find((path) => path?.endsWith('npm-cli.js') && existsSync(path));
};

const npmAudit = (cwd) => async () => {
  const cli = npmCli();
  if (!cli) return { ok: false, output: 'Could not find npm-cli.js next to node.\n' };
  return run(process.execPath, [cli, 'audit', '--omit=dev', '--audit-level=high'], { cwd });
};

// Prettier on the project's files. Line endings are left to git: core.autocrlf turns them into
// LF on commit, and CI checks the committed files with the default, LF.
const formatStep = async () => {
  const prettier = await importFrom(ROOT, 'prettier');
  const unformatted = [];
  for (const file of projectFiles()) {
    const path = join(ROOT, file);
    const info = await prettier.getFileInfo(path, {
      ignorePath: [join(ROOT, '.gitignore'), join(ROOT, '.prettierignore')],
      resolveConfig: true,
    });
    if (info.ignored || !info.inferredParser) continue;
    const options = (await prettier.resolveConfig(path)) ?? {};
    const text = readFileSync(path, 'utf8');
    const ok = await prettier.check(text, { ...options, filepath: path, endOfLine: 'auto' });
    if (!ok) unformatted.push(file);
  }
  return unformatted.length === 0
    ? { ok: true, output: '' }
    : {
        ok: false,
        output: `Not formatted (run npx prettier --write on them):\n${unformatted.join('\n')}\n`,
      };
};

// Exact paths, one a line; the engine doesn't read .secretlintignore, only secretlint's CLI does.
const secretlintIgnored = () => {
  const lines = readFileSync(join(ROOT, '.secretlintignore'), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  const patterns = lines.filter((line) => /[*?[\]!]/.test(line) || line.endsWith('/'));
  if (patterns.length > 0) {
    throw new Error(`.secretlintignore takes exact file paths, not: ${patterns.join(', ')}`);
  }
  return new Set(lines);
};

const secretsStep = async () => {
  const ignored = secretlintIgnored();
  const { createEngine } = await importFrom(ROOT, '@secretlint/node');
  const engine = await createEngine({
    cwd: ROOT,
    formatter: 'stylish',
    color: false,
    maskSecrets: true,
    configFilePath: join(ROOT, '.secretlintrc.json'),
  });
  const result = await engine.executeOnFiles({
    filePathList: projectFiles()
      .filter((file) => !ignored.has(file))
      .map((file) => join(ROOT, file)),
  });
  return { ok: result.ok, output: result.output };
};

const codeScanStep = async () => {
  const docker = await run('docker', ['version', '--format', '{{.Server.Version}}']);
  if (!docker.ok) {
    return {
      ok: false,
      output: `The code scan needs Docker, which is not running.\n${docker.output}`,
    };
  }
  // Only the source folders are mounted: a bind mount of the whole tree is very slow on Windows.
  const mounts = ['backend/src', 'frontend/src', '.semgrep', '.semgrepignore'].flatMap((path) => [
    '-v',
    `${join(ROOT, path)}:/src/${path}:ro`,
  ]);
  return run(
    'docker',
    [
      'run',
      '--rm',
      ...mounts,
      '-w',
      '/src',
      SEMGREP_IMAGE,
      'semgrep',
      'scan',
      '--error',
      '--metrics=off',
      '--disable-version-check',
      '--quiet',
      ...SEMGREP_RULES.flatMap((rules) => ['--config', rules]),
      'backend/src',
      'frontend/src',
    ],
    { env: { MSYS_NO_PATHCONV: '1' } },
  );
};

// What frontend/ changed since main: committed on this branch, staged, unstaged or new.
const frontendBase = () => {
  for (const ref of ['main', 'origin/main']) {
    try {
      return git('merge-base', 'HEAD', ref);
    } catch {}
  }
  return null;
};
const frontendChanged = (base) => {
  if (!base) return true;
  const changed = git('diff', '--name-only', base, '--', 'frontend');
  const added = git('ls-files', '--others', '--exclude-standard', '--', 'frontend');
  return changed !== '' || added !== '';
};

const frontendBuild = serial(
  () => node(FRONTEND, 'typescript/bin/tsc', ['-b']),
  () => node(FRONTEND, 'vite/bin/vite.js', ['build']),
);

const steps = () => {
  const list = [
    ['format', formatStep],
    ['standards', () => run(process.execPath, [join(BACKEND, 'scripts', 'verify-standards.cjs')])],
    ['lint:backend', () => node(BACKEND, 'eslint/bin/eslint.js', ['.'])],
    ['lint:frontend', () => node(FRONTEND, 'eslint/bin/eslint.js', ['.'])],
    ['types:backend', () => node(BACKEND, 'typescript/bin/tsc', ['-p', 'tsconfig.test.json'])],
    [
      'test:backend-unit',
      () => node(BACKEND, 'vitest/vitest.mjs', ['run', 'tests/unit', '--reporter=dot']),
    ],
    ['secrets', secretsStep],
  ];

  if (FULL) {
    const db = process.env.TEST_DATABASE_URL;
    const missing = ['TEST_DATABASE_URL', 'TEST_REDIS_URL'].filter((name) => !process.env[name]);
    list.push(
      ['build:frontend', frontendBuild],
      [
        'test:frontend',
        () => node(FRONTEND, 'vitest/vitest.mjs', ['run', '--reporter=dot', FRONTEND_WORKERS]),
      ],
      [
        'test:backend-db',
        missing.length === 0
          ? serial(
              // The tests wipe TEST_DATABASE_URL, so migrations are checked first.
              () =>
                node(
                  BACKEND,
                  'tsx/dist/cli.mjs',
                  [
                    'node_modules/typeorm/cli.js',
                    'migration:run',
                    '-d',
                    'src/infrastructure/database/data-source.ts',
                  ],
                  { DATABASE_URL: db },
                ),
              () =>
                node(
                  BACKEND,
                  'tsx/dist/cli.mjs',
                  [
                    'node_modules/typeorm/cli.js',
                    'migration:generate',
                    'src/infrastructure/database/migrations/Check',
                    '--check',
                    '-d',
                    'src/infrastructure/database/data-source.ts',
                  ],
                  { DATABASE_URL: db },
                ),
              () =>
                node(BACKEND, 'vitest/vitest.mjs', ['run', 'tests/integration', '--reporter=dot']),
            )
          : fail(
              `${missing.join(' and ')} not set: integration tests need a throwaway Postgres and Redis.`,
            ),
      ],
      ['code-scan', codeScanStep],
      ['audit:backend', npmAudit(BACKEND)],
      ['audit:frontend', npmAudit(FRONTEND)],
      ['mutation', () => node(BACKEND, '@stryker-mutator/core/bin/stryker.js', ['run'])],
    );
  } else {
    const base = frontendBase();
    if (frontendChanged(base)) {
      list.push(
        ['build:frontend', frontendBuild],
        [
          'test:frontend-changed',
          () =>
            node(FRONTEND, 'vitest/vitest.mjs', [
              'run',
              '--reporter=dot',
              '--passWithNoTests',
              FRONTEND_WORKERS,
              ...(base ? ['--changed', base] : []),
            ]),
        ],
      );
    }
  }
  return list;
};

// Each of these uses every core on its own. Run together they starve each other, and UI tests
// start failing on timeouts, so they take turns while the light steps run alongside.
const HEAVY = new Set([
  'test:backend-unit',
  'build:frontend',
  'test:frontend',
  'test:frontend-changed',
  'test:backend-db',
  'mutation',
]);
let heavyTurn = Promise.resolve();
const inTurn = (step) => {
  const turn = heavyTurn.then(step);
  heavyTurn = turn.catch(() => {});
  return turn;
};

const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`.padStart(7);

const main = async () => {
  const started = Date.now();
  // --only=a,b runs just those steps, to rerun what failed.
  const only = process.argv
    .find((arg) => arg.startsWith('--only='))
    ?.slice(7)
    .split(',');
  const list = steps().filter(([name]) => !only || only.includes(name));
  if (list.length === 0) throw new Error(`No step matches --only=${only?.join(',')}`);
  const width = Math.max(...list.map(([name]) => name.length));
  // In parallel: no two steps write the same files, and only test:backend-db uses the database.
  const results = await Promise.all(
    list.map(async ([name, step]) => {
      let t0 = Date.now();
      let result;
      try {
        result = HEAVY.has(name)
          ? await inTurn(() => {
              t0 = Date.now();
              return step();
            })
          : await step();
      } catch (error) {
        result = { ok: false, output: `${error?.stack ?? error}\n` };
      }
      const ms = Date.now() - t0;
      process.stdout.write(
        `${result.ok ? 'PASS' : 'FAIL'}  ${name.padEnd(width)} ${seconds(ms)}\n`,
      );
      return { name, ms, ...result };
    }),
  );
  const failed = results.filter((r) => !r.ok);
  for (const { name, output } of failed) {
    process.stdout.write(`\n---- ${name} ----\n${output.trimEnd()}\n`);
  }
  process.stdout.write(
    `\n${failed.length === 0 ? 'PASSED' : `FAILED: ${failed.map((f) => f.name).join(', ')}`}` +
      ` (${FULL ? 'check:full' : 'check'}, ${seconds(Date.now() - started).trim()})\n`,
  );
  process.exitCode = failed.length === 0 ? 0 : 1;
};

await main();
