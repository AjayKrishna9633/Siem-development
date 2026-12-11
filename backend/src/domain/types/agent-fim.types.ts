// A file (or, on Windows, a registry key or value) that Wazuh's FIM currently tracks on an agent.
// Times are ISO strings as Wazuh gives them; any field may be null.
export interface IFimFile {
  path: string;
  // file, registry_key or registry_value.
  type: string;
  size: number | null;
  permissions: string | null;
  uid: string | null;
  user: string | null;
  gid: string | null;
  group: string | null;
  md5: string | null;
  sha1: string | null;
  sha256: string | null;
  // When the file itself last changed.
  mtime: string | null;
  // When Wazuh last recorded it.
  recordedAt: string | null;
  // How many changes Wazuh has seen to it.
  changes: number | null;
  // Windows file attributes (e.g. ARCHIVE); empty elsewhere.
  attributes: string | null;
}

export interface IFimScan {
  startedAt: string | null;
  endedAt: string | null;
}

// One watched folder or file as the agent itself reports it (Wazuh's live syscheck settings).
// `options` are Wazuh's names, such as realtime, check_whodata or report_changes.
export interface IFimWatchedPath {
  path: string;
  options: string[];
}

// Whether the agent records who made each change (whodata):
// - active: it does;
// - fallback: whodata was asked for, but the agent couldn't start it (on Linux, auditd isn't
//   running) and watches those paths in real time instead, without the who;
// - unknown: the agent isn't connected, or hasn't received SIEMple's baseline yet.
export type FimWhodataState = 'active' | 'fallback' | 'unknown';

// Whether the agent can show what changed inside a config file (Linux runs the `diff` program):
// - failing: the newest content change on a diffs path came without its changed lines;
// - not-installed: no such change yet, and the agent's package list has no diffutils;
// - ok: diffs arrived, or diffutils is installed (always ok on Windows and macOS, which have
//   their own);
// - unknown: nothing to go on (the agent has no package inventory yet).
export type FimDiffState = 'failing' | 'not-installed' | 'ok' | 'unknown';

export interface IFimCapabilities {
  whodata: FimWhodataState;
  diff: FimDiffState;
  // The change that showed diffs failing, when diff is 'failing'.
  diffFailure: { eventTime: string; path: string } | null;
}
