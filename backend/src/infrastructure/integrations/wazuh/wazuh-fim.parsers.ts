import type {
  FimChangeType,
  FimDiff,
  IFimFileState,
  IFimWho,
} from '../../../application/types/use-case/fim.types.ts';
import type { IFimFile, IFimScan } from '../../../domain/types/agent-fim.types.ts';

// Turns the `syscheck` block of a Wazuh FIM alert into before / after states. The shapes it
// handles are in tests/fixtures/wazuh-alerts/fim-linux.jsonl and its README: every field is
// "<name>_after", plus "<name>_before" only for what changed; a deleted file's last state is in
// the _after fields too; `diff` is changed lines or one of Wazuh's notes.

type Json = Record<string, unknown>;

const CHANGES = new Set<FimChangeType>(['added', 'modified', 'deleted']);

// Wazuh's texts when report_changes is on but there's no diff to show (Wazuh 4.14).
const NO_CONTENT_CHANGE = /^No content changes were found for this file\.?$/;
const WITHHELD = /^Diff truncated due to 'nodiff' configuration/;

const asObject = (value: unknown): Json | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== ''
    ? value
    : typeof value === 'number'
      ? String(value)
      : null;

const integer = (value: unknown): number | null => {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

const state = (s: Json, suffix: 'after' | 'before'): IFimFileState => ({
  size: integer(s[`size_${suffix}`]),
  permissions: text(s[`perm_${suffix}`]),
  uid: text(s[`uid_${suffix}`]),
  user: text(s[`uname_${suffix}`]),
  gid: text(s[`gid_${suffix}`]),
  group: text(s[`gname_${suffix}`]),
  md5: text(s[`md5_${suffix}`]),
  sha1: text(s[`sha1_${suffix}`]),
  sha256: text(s[`sha256_${suffix}`]),
  mtime: text(s[`mtime_${suffix}`]),
  inode: integer(s[`inode_${suffix}`]),
});

// Only the fields that have a _before value: what changed.
const changedFields = (s: Json): Partial<IFimFileState> =>
  Object.fromEntries(Object.entries(state(s, 'before')).filter(([, v]) => v !== null));

const diffOf = (value: unknown): FimDiff | null => {
  if (typeof value !== 'string' || value.trim() === '') return null;
  if (NO_CONTENT_CHANGE.test(value.trim())) return { kind: 'metadata-only' };
  if (WITHHELD.test(value.trim())) return { kind: 'withheld' };
  // Changed lines look like a normal diff: "1a2", "> line", "< line", "---".
  if (/^\d+(,\d+)?[acd]\d+(,\d+)?$/m.test(value) || /^[<>] /m.test(value)) {
    return { kind: 'diff', text: value };
  }
  return { kind: 'other', text: value };
};

// The whodata block: Linux (auditd) gives user, login_user, effective_user and process;
// Windows gives user and process. Not seen in the lab yet, so every field is optional.
const whoOf = (value: unknown): IFimWho | null => {
  const audit = asObject(value);
  if (!audit) return null;
  const name = (key: string) => text(asObject(audit[key])?.name);
  const process = asObject(audit.process);
  const who: IFimWho = {
    user: name('user') ?? name('effective_user'),
    loginUser: name('login_user'),
    process: text(process?.name),
    processId: integer(process?.id),
  };
  return Object.values(who).some((v) => v !== null) ? who : null;
};

// One entry of GET /syscheck/{agent} (tests/fixtures/wazuh-syscheck). `attributes` is missing on
// some entries; registry entries have no hashes or owner.
export const toFimFile = (raw: Json): IFimFile | null => {
  const path = text(raw.file);
  if (!path) return null;
  return {
    path,
    type: text(raw.type) ?? 'file',
    size: integer(raw.size),
    permissions: text(raw.perm),
    uid: text(raw.uid),
    user: text(raw.uname),
    gid: text(raw.gid),
    group: text(raw.gname),
    md5: text(raw.md5),
    sha1: text(raw.sha1),
    sha256: text(raw.sha256),
    mtime: text(raw.mtime),
    recordedAt: text(raw.date),
    changes: integer(raw.changes),
    attributes: text(raw.attributes),
  };
};

export const toFimScan = (raw: Json): IFimScan => ({
  startedAt: text(raw.start),
  endedAt: text(raw.end),
});

export interface IParsedFim {
  path: string;
  // Registry changes only: the value inside the key that `path` names.
  valueName: string | null;
  change: FimChangeType;
  mode: string | null;
  changedAttributes: string[];
  before: Partial<IFimFileState>;
  after: IFimFileState;
  diff: FimDiff | null;
  who: IFimWho | null;
}

// null when the alert has no usable syscheck block (not a FIM alert, or a shape we don't know).
export const parseFimAlert = (event: Json): IParsedFim | null => {
  const s = asObject(event.syscheck);
  const path = text(s?.path);
  const change = text(s?.event);
  if (!s || !path || !change || !CHANGES.has(change as FimChangeType)) return null;
  const attributes = Array.isArray(s.changed_attributes)
    ? s.changed_attributes.filter((a): a is string => typeof a === 'string')
    : [];
  return {
    path,
    valueName: text(s.value_name),
    change: change as FimChangeType,
    mode: text(s.mode),
    changedAttributes: attributes,
    before: change === 'modified' ? changedFields(s) : {},
    after: state(s, 'after'),
    diff: diffOf(s.diff),
    who: whoOf(s.audit),
  };
};
