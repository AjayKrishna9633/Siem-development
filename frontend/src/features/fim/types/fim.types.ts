export type FimChangeType = 'added' | 'modified' | 'deleted';

// A file as Wazuh describes it; any field can be null.
export interface IFimFileState {
  size: number | null;
  permissions: string | null;
  uid: string | null;
  user: string | null;
  gid: string | null;
  group: string | null;
  md5: string | null;
  sha1: string | null;
  sha256: string | null;
  mtime: string | null;
  inode: number | null;
}

export type FimDiff =
  | { kind: 'diff'; text: string }
  | { kind: 'metadata-only' }
  | { kind: 'withheld' }
  | { kind: 'other'; text: string };

export interface IFimWho {
  user: string | null;
  loginUser: string | null;
  process: string | null;
  processId: number | null;
}

// GET /api/fim/changes item.
export interface IFimChange {
  id: string;
  time: string;
  agent: { id: string; name: string };
  path: string;
  // The registry value that changed, when `path` is a registry key.
  valueName: string | null;
  change: FimChangeType;
  mode: string | null;
  changedAttributes: string[];
  // Only the fields that changed.
  before: Partial<IFimFileState>;
  // Now, or, for a deleted file, as it last was.
  after: IFimFileState;
  diff: FimDiff | null;
  who: IFimWho | null;
  rule: { id: string; level: number; description: string | null; mitre: string[] };
}

export interface IFimChangeDetail extends IFimChange {
  raw: Record<string, unknown>;
}

export interface IFimChangePage {
  items: IFimChange[];
  nextCursor: string | null;
}

export type FimRange = '1h' | '24h' | '7d' | '30d';

// The page's filters, kept in the URL.
export interface IFimFilters {
  range: FimRange;
  agentId?: string;
  change?: FimChangeType;
  // An exact file, or everything under a folder.
  path?: string;
  pathMode?: 'file' | 'folder';
}

export interface IFimChangeQuery {
  from: string;
  to: string;
  agentId?: string;
  change?: FimChangeType;
  path?: string;
  folder?: string;
}

// GET /api/agents/:id/fim item: a file Wazuh tracks now.
export interface IFimFile {
  path: string;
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
  mtime: string | null;
  recordedAt: string | null;
  changes: number | null;
  attributes: string | null;
}

export interface IFimFileList {
  items: IFimFile[];
  total: number;
  limit: number;
  offset: number;
}

// endedAt is null while a scan is running.
export interface IFimScan {
  startedAt: string | null;
  endedAt: string | null;
}

// What the agent can record (GET /agents/:id/fim/capabilities). `fallback`: whodata couldn't
// start (auditd not running), so changes arrive without who made them. `failing` /
// `not-installed`: config file changes arrive, or will, without the changed lines.
export interface IFimCapabilities {
  whodata: 'active' | 'fallback' | 'unknown';
  diff: 'failing' | 'not-installed' | 'ok' | 'unknown';
  diffFailure: { eventTime: string; path: string } | null;
}
