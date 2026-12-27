import type {
  FimChangeType,
  FimRange,
  IFimChange,
  IFimChangeQuery,
  IFimFileState,
  IFimFilters,
} from '../types/fim.types.ts';

export const RANGE_OPTIONS: FimRange[] = ['1h', '24h', '7d', '30d'];
export const DEFAULT_RANGE: FimRange = '24h';
const CHANGES: FimChangeType[] = ['added', 'modified', 'deleted'];

const HOUR_MS = 3_600_000;
const PRESET_MS: Record<FimRange, number> = {
  '1h': HOUR_MS,
  '24h': 24 * HOUR_MS,
  '7d': 7 * 24 * HOUR_MS,
  '30d': 30 * 24 * HOUR_MS,
};

const AGENT_ID = /^\d{3,16}$/;
const EVENT_ID = /^[1-9]\d{0,18}$/;

export const isChangeId = (value: string) => EVENT_ID.test(value);

// A full path the API accepts: Linux (/etc/...), Windows (c:\...) or the registry (HKEY_...\...),
// no control characters.
export const isFullPath = (value: string): boolean =>
  value.length <= 1024 &&
  [...value].every((ch) => ch.charCodeAt(0) >= 0x20) &&
  (value.startsWith('/') || /^([A-Za-z]:|HKEY_[A-Z_]+)\\/.test(value));

export const filtersFromParams = (params: URLSearchParams): IFimFilters => {
  const range = params.get('range');
  const agentId = params.get('agent');
  const change = params.get('change');
  const path = params.get('path')?.trim();
  const folder = params.get('folder')?.trim();
  const chosen =
    path && isFullPath(path)
      ? { path, pathMode: 'file' as const }
      : folder && isFullPath(folder)
        ? { path: folder, pathMode: 'folder' as const }
        : {};
  return {
    range: RANGE_OPTIONS.includes(range as FimRange) ? (range as FimRange) : DEFAULT_RANGE,
    ...(agentId && AGENT_ID.test(agentId) && { agentId }),
    ...(change && CHANGES.includes(change as FimChangeType) && { change: change as FimChangeType }),
    ...chosen,
  };
};

export const filtersToParams = (f: IFimFilters): URLSearchParams => {
  const params = new URLSearchParams();
  if (f.range !== DEFAULT_RANGE) params.set('range', f.range);
  if (f.agentId) params.set('agent', f.agentId);
  if (f.change) params.set('change', f.change);
  if (f.path) params.set(f.pathMode === 'folder' ? 'folder' : 'path', f.path);
  return params;
};

// No end is sent: this computer's clock may be behind and would hide the newest changes.
export const toQuery = (f: IFimFilters, now: Date): IFimChangeQuery => ({
  from: new Date(now.getTime() - PRESET_MS[f.range]).toISOString(),
  agentId: f.agentId,
  change: f.change,
  ...(f.path && (f.pathMode === 'folder' ? { folder: f.path } : { path: f.path })),
});

export const hasActiveFilters = (f: IFimFilters) =>
  f.range !== DEFAULT_RANGE || !!(f.agentId || f.change || f.path);

export const CHANGE_LABELS: Record<FimChangeType, string> = {
  added: 'Added',
  modified: 'Changed',
  deleted: 'Deleted',
};

// What a row is called (the file, or the registry value) and where it is. The place is split so
// the table can cut its middle and keep the last two folders.
export const splitPath = (path: string, valueName: string | null) => {
  const separator = path.includes('\\') ? '\\' : '/';
  const parts = path.split(separator);
  const name = valueName ?? parts.pop() ?? path;
  const parent = parts.join(separator);
  const cut = parts.length > 3 ? parts.slice(0, -2).join(separator).length : 0;
  return { name, head: parent.slice(0, cut), tail: parent.slice(cut) };
};

export interface IFimChangeGroup {
  key: string;
  changes: IFimChange[];
}

// Registry changes of one agent, key and minute become one group, placed where its newest change
// was. Everything else stays on its own. Only the rows of the current page are grouped.
export const groupChanges = (changes: IFimChange[]): IFimChangeGroup[] => {
  const groups = new Map<string, IFimChangeGroup>();
  for (const change of changes) {
    const key = change.path.startsWith('HKEY_')
      ? [change.agent.id, change.path, change.time.slice(0, 16)].join('|')
      : change.id;
    const group = groups.get(key);
    if (group) group.changes.push(change);
    else groups.set(key, { key, changes: [change] });
  }
  return [...groups.values()];
};

// What a change happened to, for wording: a file, or a registry value or key.
export const changedThing = (change: Pick<IFimChange, 'path' | 'valueName'>) => {
  if (!change.path.startsWith('HKEY_')) return 'file';
  return change.valueName ? 'registry value' : 'registry key';
};

// Wazuh's changed_attributes in words, grouped: content, permissions, owner and group, the rest.
export const describeChange = (change: IFimChange): string => {
  if (change.change !== 'modified') return CHANGE_LABELS[change.change];
  const a = new Set(change.changedAttributes);
  const parts: string[] = [];
  if (['size', 'md5', 'sha1', 'sha256'].some((k) => a.has(k))) parts.push('Content');
  if (a.has('permission')) parts.push('Permissions');
  const owner = ['uid', 'user_name'].some((k) => a.has(k));
  const group = ['gid', 'group_name'].some((k) => a.has(k));
  if (owner && group) parts.push('Owner and group');
  else if (owner) parts.push('Owner');
  else if (group) parts.push('Group');
  if (a.has('inode')) parts.push('Inode');
  if (a.has('attributes')) parts.push('Attributes');
  if (parts.length === 0 && a.has('mtime')) parts.push('Modification time');
  return parts.length ? parts.join(', ') : 'Changed';
};

// The rows of the before / after table, in a fixed order, with readable labels.
export const FILE_FIELDS: { key: keyof IFimFileState; label: string; mono?: boolean }[] = [
  { key: 'size', label: 'Size' },
  { key: 'permissions', label: 'Permissions', mono: true },
  { key: 'user', label: 'Owner' },
  { key: 'uid', label: 'Owner ID', mono: true },
  { key: 'group', label: 'Group' },
  { key: 'gid', label: 'Group ID', mono: true },
  { key: 'mtime', label: 'Modified', mono: true },
  { key: 'inode', label: 'Inode', mono: true },
  { key: 'md5', label: 'MD5', mono: true },
  { key: 'sha1', label: 'SHA-1', mono: true },
  { key: 'sha256', label: 'SHA-256', mono: true },
];

export const formatValue = (key: keyof IFimFileState, value: unknown): string => {
  if (value === null || value === undefined || value === '') return '—';
  if (key === 'size' && typeof value === 'number') return formatBytes(value);
  return String(value);
};

export const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
};

// Wazuh's diff is the classic "1a2 / > line / < line" format: mark each line for display.
export const diffLines = (
  text: string,
): { kind: 'added' | 'removed' | 'context' | 'hunk'; text: string }[] =>
  text
    .replace(/\r/g, '')
    .split('\n')
    .filter((line, i, all) => !(line === '' && i === all.length - 1))
    .map((line) =>
      line.startsWith('> ')
        ? { kind: 'added' as const, text: line.slice(2) }
        : line.startsWith('< ')
          ? { kind: 'removed' as const, text: line.slice(2) }
          : /^\d+(,\d+)?[acd]\d+(,\d+)?$/.test(line) || line === '---'
            ? { kind: 'hunk' as const, text: line }
            : { kind: 'context' as const, text: line },
    );
