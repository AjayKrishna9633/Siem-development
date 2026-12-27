export type FimChangeType = 'added' | 'modified' | 'deleted';

// A file as Wazuh describes it. Any field can be missing (Windows reports no uid/gid, a
// registry key no hashes), so each is null when absent.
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

// What happened to the content, when Wazuh was asked to record it (report_changes):
// - diff: the changed lines;
// - metadata-only: Wazuh compared the content and nothing in it changed;
// - withheld: the path is "nodiff", so the content never left the host;
// - other: some other note from Wazuh, kept as text.
// null when the path doesn't record content (the usual case).
export type FimDiff =
  | { kind: 'diff'; text: string }
  | { kind: 'metadata-only' }
  | { kind: 'withheld' }
  | { kind: 'other'; text: string };

// Who changed the file: only on "whodata" paths (Windows; Linux hosts with auditd).
export interface IFimWho {
  user: string | null;
  loginUser: string | null;
  process: string | null;
  processId: number | null;
}

export interface IFimChange {
  // The security_events id (a bigint, as a string).
  id: string;
  eventTime: string;
  agentId: string;
  agentName: string;
  path: string;
  valueName: string | null;
  change: FimChangeType;
  // realtime, whodata or scheduled: how Wazuh noticed.
  mode: string | null;
  // Wazuh's names for what changed: size, permission, uid, user_name, md5, ...
  changedAttributes: string[];
  // Only the fields that changed (modified files); empty otherwise.
  before: Partial<IFimFileState>;
  // The file now, or, when deleted, as it last was.
  after: IFimFileState;
  diff: FimDiff | null;
  who: IFimWho | null;
  ruleId: string;
  ruleLevel: number;
  ruleDescription: string | null;
  mitreIds: string[];
}

export interface IFimChangeDetail extends IFimChange {
  raw: Record<string, unknown>;
}

export interface IFimChangeFilter {
  from: Date;
  // None: up to the newest.
  to?: Date;
  agentId?: string;
  change?: FimChangeType;
  // Exact path, or everything under a folder (ending in / or \).
  path?: string;
  folder?: string;
}

export interface IFimChangePage {
  items: IFimChange[];
  nextCursor: string | null;
}
