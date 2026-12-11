import type { FimDiffState, FimWhodataState, IFimWatchedPath } from '../types/agent-fim.types.ts';
import type { OsFamily } from '../types/agent-inventory.types.ts';
import { LINUX_WATCH, WINDOWS_WATCH } from './collection-baseline.policy.ts';

// What an agent can and can't record, worked out from what Wazuh reports. Checked against
// Wazuh 4.14 (tests/fixtures/wazuh-syscheck/README.md):
// - When whodata can't start (on Linux: auditd not running, logged as 6923 then 6913), the agent
//   switches those paths to real time in memory, and its live settings (GET
//   /agents/{id}/config/syscheck/syscheck) then show them as "realtime" without "check_whodata".
// - When the diff program fails (6714, only in the agent's own log), the change still arrives,
//   just without its changed lines.

const WHODATA = 'check_whodata';
const REALTIME = 'realtime';

// The baseline's own paths, as the agent reports them. Linux paths come back as written; paths
// with a wildcard are expanded by the agent, so they're left out. Windows expands %WINDIR% and
// may change the case, so its paths are matched by their ending (not yet seen in the lab).
const LINUX_BASELINE_PATHS = new Set(
  LINUX_WATCH.flatMap((group) => group.paths).filter((path) => !path.includes('*')),
);
const WINDOWS_BASELINE_ENDINGS = WINDOWS_WATCH.flatMap((group) => group.paths)
  .filter((path) => !path.includes('*'))
  .map((path) => path.replace(/^%[^%]+%/, '').toLowerCase());

const isBaselinePath = (path: string, family: OsFamily): boolean => {
  if (family === 'windows') {
    const lower = path.toLowerCase();
    return WINDOWS_BASELINE_ENDINGS.some((ending) => lower.endsWith(ending));
  }
  return LINUX_BASELINE_PATHS.has(path);
};

// Fallback when any of the baseline's paths is watched in real time without whodata, even if
// others kept it (Wazuh can switch single paths, 6619). Active when the baseline's paths all have
// whodata. Unknown when the agent has none of them yet (the baseline hasn't reached it).
export const whodataStateOf = (
  watched: readonly IFimWatchedPath[] | null,
  family: OsFamily,
): FimWhodataState => {
  if (!watched) return 'unknown';
  const baseline = watched.filter((entry) => isBaselinePath(entry.path, family));
  if (baseline.length === 0) return 'unknown';
  const fellBack = baseline.some(
    (entry) => entry.options.includes(REALTIME) && !entry.options.includes(WHODATA),
  );
  if (fellBack) return 'fallback';
  return baseline.some((entry) => entry.options.includes(WHODATA)) ? 'active' : 'unknown';
};

// "/home/*/.ssh" style: a * stands for one folder name.
const covers = (entry: string, path: string): boolean => {
  const pattern = entry
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]+');
  return new RegExp(`^${pattern}(/|$)`).test(path);
};

// Whether the baseline records diffs for this Linux path. Wazuh applies the most specific entry,
// so /etc/ssh/sshd_config.d/x has diffs although /etc doesn't.
export const isLinuxDiffPath = (path: string): boolean => {
  let best: { length: number; diffs: boolean } | null = null;
  for (const group of LINUX_WATCH) {
    for (const entry of group.paths) {
      if (covers(entry, path) && (!best || entry.length > best.length)) {
        best = { length: entry.length, diffs: group.diffs };
      }
    }
  }
  return best?.diffs ?? false;
};

const CONTENT_ATTRIBUTES = new Set(['md5', 'sha1', 'sha256']);

export interface IFimContentChange {
  eventTime: string;
  path: string;
  changedAttributes: string[];
  // Whether Wazuh sent anything about the content (changed lines or one of its notes).
  hasDiff: boolean;
}

export interface IDiffEvidence {
  failed: boolean;
  eventTime: string;
  path: string;
}

// The newest change whose content changed on a path the baseline records diffs for: did its
// changed lines arrive? `changes` are "modified" changes, newest first.
export const diffEvidenceOf = (changes: readonly IFimContentChange[]): IDiffEvidence | null => {
  const latest = changes.find(
    (change) =>
      isLinuxDiffPath(change.path) &&
      change.changedAttributes.some((name) => CONTENT_ATTRIBUTES.has(name)),
  );
  return latest
    ? { failed: !latest.hasDiff, eventTime: latest.eventTime, path: latest.path }
    : null;
};

export const DIFF_PACKAGE = 'diffutils';

// Evidence beats the package list: a change that arrived with or without its lines says what
// happened. Without one, the package list says whether diff is there at all.
export const diffStateOf = (input: {
  family: OsFamily;
  evidence: IDiffEvidence | null;
  // null when the agent has no package inventory yet.
  diffutilsInstalled: boolean | null;
}): FimDiffState => {
  // Windows has its own fc and macOS ships diff with the system, outside any package.
  if (input.family === 'windows' || input.family === 'macos') return 'ok';
  if (input.evidence) return input.evidence.failed ? 'failing' : 'ok';
  if (input.diffutilsInstalled === null) return 'unknown';
  return input.diffutilsInstalled ? 'ok' : 'not-installed';
};
