export type FimOs = 'linux' | 'windows';
export type FimListKind = 'watch' | 'ignore';

export interface IFimPathLists {
  watch: string[];
  ignore: string[];
}

export type FimExtras = Record<FimOs, IFimPathLists>;

// SIEMple's own settings for one system, shown read-only.
export interface IFimDefaults {
  watched: { path: string; diffs: boolean }[];
  registry: string[];
  ignored: string[];
  noDiff: string[];
}

export interface IFimSettings {
  defaults: Record<FimOs, IFimDefaults>;
  extras: FimExtras;
  version: number;
  updatedAt: string | null;
  limits: { perList: number; pathLength: number };
}

// What happened to agent.conf after a save; null when nothing changed.
export type FimBaselineApply = 'applied' | 'pending' | 'conflict' | null;

export interface IFimSettingsSaved {
  settings: IFimSettings;
  baseline: FimBaselineApply;
}

// A refused entry, keyed like the API's fields: "linux.ignore.2", or "linux.watch" for a list.
export type FimFieldErrors = Record<string, string>;
