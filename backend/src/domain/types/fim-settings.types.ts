// Paths an administrator adds to SIEMple's file integrity baseline (Settings → File integrity).
// SIEMple's own defaults are fixed in constants/fim-baseline.ts; these are merged after them.

export type FimOs = 'linux' | 'windows';

export type FimListKind = 'watch' | 'ignore';

export const FIM_OSES: readonly FimOs[] = ['linux', 'windows'];
export const FIM_LIST_KINDS: readonly FimListKind[] = ['watch', 'ignore'];

export interface IFimPathLists {
  // Watched as changes happen, with who did it where the host allows, and never with diffs.
  watch: string[];
  // Left out of file integrity entirely (Wazuh compares the start of the path).
  ignore: string[];
}

export type FimExtras = Record<FimOs, IFimPathLists>;

export interface IFimSettings {
  extras: FimExtras;
  // Raised on every save: a save must name the version it read, so two admins can't overwrite
  // each other's changes unnoticed.
  version: number;
  updatedBy: string | null;
  updatedAt: Date | null;
}

export const emptyFimExtras = (): FimExtras => ({
  linux: { watch: [], ignore: [] },
  windows: { watch: [], ignore: [] },
});

// File integrity (syscheck). How Wazuh 4.14 combines this with the agent's own ossec.conf, checked
// on real agents (tests/fixtures/wazuh-syscheck/README.md):
// - A path listed here and in ossec.conf gets the options given here; the agent's other paths,
//   its scan frequency and its ignore / nodiff lists stay, and these lists are added to them.
// - When paths overlap, the most specific entry's options apply: /etc is watched without diffs,
//   /etc/ssh/sshd_config inside it with them.
// - A path that doesn't exist yet is accepted and reported as added when it appears.
// - Wildcards (/home/*/.ssh) are expanded when the agent starts and at each scan, so a new user's
//   folder is watched from the next scan (or Scan now).
// - whodata records who made the change: always on Windows, on Linux only where auditd runs.
//   Without auditd the agent logs a warning and watches in real time, without the user.
// - sregex is Wazuh's simple pattern: ^, $ and | only, no groups or character classes.
// - A plain <ignore> matches the START of a path, ignoring case (strncasecmp in Wazuh 4.14's
//   fim_check_ignore): /etc/sudo would also hide /etc/sudoers. On Windows it is expanded
//   (%WINDIR%) and lowercased first. An sregex <ignore> is neither expanded nor lowercased, and
//   is matched against the path as the agent has it, which Windows agents lowercase.

// One <directories> entry: the paths and whether changed lines are kept.
export interface IFimWatchGroup {
  paths: readonly string[];
  diffs: boolean;
}

export interface IFimPathProblem {
  os: FimOs;
  kind: FimListKind;
  // null for a problem with the whole list (too many entries).
  index: number | null;
  message: string;
}
