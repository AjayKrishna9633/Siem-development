// Runs the quality gate when Claude Code tries to finish a turn, and sends failures back to it.
//   node check-gate.mjs baseline   SessionStart: remember the tree, so chat-only turns skip the gate
//   node check-gate.mjs            Stop: run the gate if the tree changed, with at most MAX_RETRIES
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MAX_RETRIES = 3;
// Under the hook's own timeout, which would throw the result away and let the turn end.
const GATE_TIMEOUT_MS = 9 * 60_000;
const MAX_OUTPUT = 8_000;

const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
const root = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();
const stateDir = join(root, '.claude', 'state');
const session = String(input.session_id ?? 'default').replace(/[^\w-]/g, '_');
const stateFile = join(stateDir, `${session}.json`);

const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

// HEAD, tracked changes and untracked files, so a commit made mid-turn counts as a change too.
const fingerprint = () => {
  const hash = createHash('sha256');
  hash.update(git('rev-parse', 'HEAD')).update(git('diff', 'HEAD', '--binary'));
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z').split('\0');
  for (const file of untracked.filter(Boolean)) {
    const path = join(root, file);
    hash.update(file);
    if (existsSync(path) && lstatSync(path).isFile()) hash.update(readFileSync(path));
  }
  return hash.digest('hex');
};

const load = () => {
  try {
    return JSON.parse(readFileSync(stateFile, 'utf8'));
  } catch {
    return { settled: null, red: false, retries: 0 };
  }
};
const save = (state) => {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state));
};
const say = (output) => process.stdout.write(JSON.stringify(output));

const main = () => {
  if (process.argv[2] === 'baseline') {
    // Also fires on resume and compaction: keep what this session already knows.
    if (!existsSync(stateFile)) save({ settled: fingerprint(), red: false, retries: 0 });
    return;
  }

  const state = load();
  // False means the person started this turn, so it gets a fresh set of retries.
  if (!input.stop_hook_active) state.retries = 0;

  if (fingerprint() === state.settled) {
    save(state);
    if (state.red) say({ systemMessage: 'The quality gate is still RED from an earlier turn.' });
    return;
  }

  const run = spawnSync(process.execPath, [join(root, 'scripts', 'check.mjs')], {
    cwd: root,
    encoding: 'utf8',
    timeout: GATE_TIMEOUT_MS,
    maxBuffer: 256 * 1024 * 1024,
  });
  if (run.status === 0) {
    save({ settled: fingerprint(), red: false, retries: 0 });
    return;
  }

  const why = run.error ? `The gate did not finish: ${run.error.message}\n` : '';
  const output = `${why}${run.stdout ?? ''}${run.stderr ?? ''}`.slice(-MAX_OUTPUT);

  if (state.retries >= MAX_RETRIES) {
    save({ settled: fingerprint(), red: true, retries: 0 });
    say({
      continue: false,
      stopReason: `Quality gate still failing after ${MAX_RETRIES} retries. Over to you.\n\n${output}`,
    });
    return;
  }

  state.retries += 1;
  save(state);
  process.stderr.write(
    `Quality gate failed (retry ${state.retries} of ${MAX_RETRIES}). Fix the cause, not the check. ` +
      `Rules: docs/ENGINEERING_GATES.md\n\n${output}`,
  );
  process.exitCode = 2;
};

main();
