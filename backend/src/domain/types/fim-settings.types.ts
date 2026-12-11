// Paths an administrator adds to SIEMple's file integrity baseline (Settings → File integrity).
// SIEMple's own defaults are fixed in collection-baseline.policy.ts; these are merged after them.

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
