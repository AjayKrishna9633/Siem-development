import {
  FIM_LIST_KINDS,
  FIM_OSES,
  type FimExtras,
  type FimListKind,
  type FimOs,
  type IFimSettings,
} from '../../../domain/types/fim-settings.types.ts';
import type {
  IFimDefaultsView,
  IFimSettingsView,
} from '../../types/use-case/fim-settings.types.ts';
import type { IFimWatchGroup } from '../../../domain/types/fim-settings.types.ts';
import {
  LINUX_ACCOUNT_FILES,
  LINUX_IGNORE,
  LINUX_NO_DIFF,
  LINUX_WATCH,
  UPDATE_ORCHESTRATOR_TASKS,
  WINDOWS_REGISTRY,
  WINDOWS_WATCH,
} from '../../../domain/constants/fim-baseline.ts';
import { FIM_EXTRAS_LIMIT, FIM_PATH_MAX_LENGTH } from '../../../domain/constants/fim.ts';

const watched = (groups: readonly IFimWatchGroup[]) =>
  groups.flatMap((group) => group.paths.map((path) => ({ path, diffs: group.diffs })));

// Read from the policy that writes agent.conf, so the page can't drift from what agents get.
// Patterns are shown as the paths they stand for.
const DEFAULTS: Record<FimOs, IFimDefaultsView> = {
  linux: {
    watched: watched(LINUX_WATCH),
    registry: [],
    ignored: [...LINUX_IGNORE, ...LINUX_ACCOUNT_FILES.map((name) => `/etc/${name}-`)],
    noDiff: [
      ...LINUX_NO_DIFF,
      '/etc/ssh/ssh_host_*',
      '/etc/ssl/private',
      '/root/.ssh/id_*',
      '/home/*/.ssh/id_*',
    ],
  },
  windows: {
    watched: watched(WINDOWS_WATCH),
    registry: [...WINDOWS_REGISTRY],
    ignored: UPDATE_ORCHESTRATOR_TASKS.map(
      (task) => `%WINDIR%\\System32\\Tasks\\Microsoft\\Windows\\UpdateOrchestrator\\${task}`,
    ),
    noDiff: [],
  },
};

export const toFimSettingsView = (settings: IFimSettings): IFimSettingsView => ({
  defaults: DEFAULTS,
  extras: settings.extras,
  version: settings.version,
  updatedAt: settings.updatedAt,
  limits: { perList: FIM_EXTRAS_LIMIT, pathLength: FIM_PATH_MAX_LENGTH },
});

export type FimExtrasChange = Record<FimOs, Record<FimListKind, string[]>>;

// What a save adds and removes, list by list. Windows paths compare ignoring case, as Wazuh does.
export const fimExtrasChanges = (
  before: FimExtras,
  after: FimExtras,
): { added: FimExtrasChange; removed: FimExtrasChange; changed: boolean } => {
  const added = {} as FimExtrasChange;
  const removed = {} as FimExtrasChange;
  let changed = false;
  for (const os of FIM_OSES) {
    const key = (path: string) => (os === 'windows' ? path.toLowerCase() : path);
    added[os] = { watch: [], ignore: [] };
    removed[os] = { watch: [], ignore: [] };
    for (const kind of FIM_LIST_KINDS) {
      const old = new Set(before[os][kind].map(key));
      const now = new Set(after[os][kind].map(key));
      added[os][kind] = after[os][kind].filter((p) => !old.has(key(p)));
      removed[os][kind] = before[os][kind].filter((p) => !now.has(key(p)));
      // Order and spelling count as a change too: they are what gets written.
      if (before[os][kind].join('\n') !== after[os][kind].join('\n')) changed = true;
    }
  }
  return { added, removed, changed };
};
