import type { FimExtras, FimOs } from '../../../domain/types/fim-settings.types.ts';

// SIEMple's own file integrity settings for one system, shown read-only next to the
// administrator's entries.
export interface IFimDefaultsView {
  watched: { path: string; diffs: boolean }[];
  // Windows registry keys, checked at each scan; empty on Linux.
  registry: string[];
  ignored: string[];
  // Changes alert, but their content never leaves the host; empty on Windows.
  noDiff: string[];
}

export interface IFimSettingsView {
  defaults: Record<FimOs, IFimDefaultsView>;
  extras: FimExtras;
  version: number;
  updatedAt: Date | null;
  limits: { perList: number; pathLength: number };
}

// What happened to agent.conf after a save: written (or already so), Wazuh not reachable (the
// baseline job writes it later), or SIEMple's markers in agent.conf are broken.
export type FimBaselineApply = 'applied' | 'pending' | 'conflict';

export interface IFimSettingsSaveResult {
  settings: IFimSettingsView;
  // null when nothing changed, so nothing was written.
  baseline: FimBaselineApply | null;
}
