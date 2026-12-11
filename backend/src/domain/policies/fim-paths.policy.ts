import {
  LINUX_PROTECTED,
  LINUX_WATCH,
  WINDOWS_PROTECTED,
  WINDOWS_WATCH,
} from './collection-baseline.policy.ts';
import {
  FIM_LIST_KINDS,
  FIM_OSES,
  type FimExtras,
  type FimListKind,
  type FimOs,
} from '../types/fim-settings.types.ts';

// Rules for the paths an administrator adds in Settings → File integrity. They go into the shared
// agent.conf that every agent in the 'default' group loads, so they are checked strictly here and
// again before each write (usableFimExtras), not trusted from the database.
//
// How Wazuh 4.14 reads them (collection-baseline.policy.ts has the details): a watched path may
// use * and ? wildcards; an <ignore> is compared with the START of each path, ignoring case, on
// Linux too. So an ignore is checked as a prefix: /etc/sudo is refused because it would hide
// /etc/sudoers.

export const FIM_EXTRAS_LIMIT = 50;
export const FIM_PATH_MAX_LENGTH = 255;

// Folder variables a Windows agent expands, with what they stand for when comparing paths. The
// system drive is taken as C:, so a host installed elsewhere is compared as if it were on C:.
const WINDOWS_VARIABLES: Readonly<Record<string, string>> = {
  '%windir%': 'c:\\windows',
  '%systemroot%': 'c:\\windows',
  '%systemdrive%': 'c:',
  '%programdata%': 'c:\\programdata',
  '%programfiles%': 'c:\\program files',
  '%programfiles(x86)%': 'c:\\program files (x86)',
};

// The system's live state, not files on disk: Wazuh can't watch them usefully.
const LINUX_PSEUDO_ROOTS = new Set(['proc', 'sys', 'dev', 'run']);

export interface IFimPathProblem {
  os: FimOs;
  kind: FimListKind;
  // null for a problem with the whole list (too many entries).
  index: number | null;
  message: string;
}

export const FIM_MESSAGES = {
  EMPTY: 'Enter a path',
  TOO_LONG: `A path can be at most ${FIM_PATH_MAX_LENGTH} characters`,
  CONTROL: 'A path cannot contain line breaks or other control characters',
  LINUX_CHARS: `A path cannot contain < > & " ' or commas`,
  WINDOWS_CHARS: `A path cannot contain < > & " ' | or commas`,
  IGNORE_WILDCARD:
    "Ignored paths are matched as written, from the start: wildcards (* and ?) aren't supported",
  LINUX_ABSOLUTE: 'Use a full path that starts with /, such as /opt/app/config',
  WINDOWS_ABSOLUTE: 'Use a full path such as C:\\Tools or %PROGRAMDATA%\\Vendor',
  WINDOWS_VARIABLE:
    'Only %WINDIR%, %SYSTEMROOT%, %SYSTEMDRIVE%, %PROGRAMDATA%, %PROGRAMFILES% and %PROGRAMFILES(X86)% can be used',
  ROOT: "The whole disk can't be watched or ignored: name a folder",
  DOUBLED: 'Remove the doubled separator',
  DOTS: 'A path cannot contain . or .. folders',
  PSEUDO: (root: string) =>
    `/${root} holds the system's live state, not files, so it can't be used`,
  COLON: 'A colon is only allowed after the drive letter',
  SHORT_NAME: 'Use the full folder name, not a short name like PROGRA~1',
  DUPLICATE: 'This path is listed twice',
  ALREADY_WATCHED: 'SIEMple already watches this path',
  HIDES_DEFAULT: (path: string) =>
    `This would hide ${path}, which SIEMple watches because attackers use it to stay on a host`,
  HIDES_OWN: (path: string) => `This would hide ${path}, which you watch`,
  TOO_MANY: (kind: FimListKind) =>
    `At most ${FIM_EXTRAS_LIMIT} ${kind === 'watch' ? 'watched' : 'ignored'} paths per system`,
} as const;

// Trimmed, forward slashes turned around on Windows, and no trailing separator.
export const normalizeFimPath = (os: FimOs, raw: string): string => {
  let path = raw.trim();
  if (os === 'windows') path = path.replace(/\//g, '\\');
  const separator = os === 'windows' ? '\\' : '/';
  while (path.length > 1 && path.endsWith(separator)) path = path.slice(0, -1);
  return path;
};

const hasWildcard = (segment: string): boolean => /[*?]/.test(segment);

// Line breaks, NUL and the rest of the C0 controls, and DEL.
const hasControlCharacter = (path: string): boolean =>
  [...path].some((c) => {
    const code = c.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

const segmentsProblem = (os: FimOs, segments: string[]): string | null => {
  if (segments.length === 0 || /^[*?]+$/.test(segments[0] ?? '')) return FIM_MESSAGES.ROOT;
  if (segments.some((s) => s === '')) return FIM_MESSAGES.DOUBLED;
  if (segments.some((s) => s === '.' || s === '..')) return FIM_MESSAGES.DOTS;
  if (os === 'linux') {
    const root = segments[0] as string;
    if (LINUX_PSEUDO_ROOTS.has(root)) return FIM_MESSAGES.PSEUDO(root);
  } else {
    if (segments.some((s) => s.includes(':'))) return FIM_MESSAGES.COLON;
    if (segments.some((s) => /~\d/.test(s))) return FIM_MESSAGES.SHORT_NAME;
  }
  return null;
};

// What's wrong with one path on its own, or null. Expects a normalized path.
export const fimPathProblem = (os: FimOs, kind: FimListKind, path: string): string | null => {
  if (path === '') return FIM_MESSAGES.EMPTY;
  if (path.length > FIM_PATH_MAX_LENGTH) return FIM_MESSAGES.TOO_LONG;
  if (hasControlCharacter(path)) return FIM_MESSAGES.CONTROL;
  if (os === 'linux' && /[<>&"',]/.test(path)) return FIM_MESSAGES.LINUX_CHARS;
  if (os === 'windows' && /[<>&"',|]/.test(path)) return FIM_MESSAGES.WINDOWS_CHARS;
  if (kind === 'ignore' && hasWildcard(path)) return FIM_MESSAGES.IGNORE_WILDCARD;

  if (os === 'linux') {
    if (!path.startsWith('/')) return FIM_MESSAGES.LINUX_ABSOLUTE;
    if (path === '/') return FIM_MESSAGES.ROOT;
    return segmentsProblem(os, path.split('/').slice(1));
  }

  const match = /^(?:([a-z]):|(%[^%\\]+%))(\\.*)?$/i.exec(path);
  if (!match) return FIM_MESSAGES.WINDOWS_ABSOLUTE;
  const [, drive, variable, rest] = match;
  if (variable && !(variable.toLowerCase() in WINDOWS_VARIABLES)) {
    return FIM_MESSAGES.WINDOWS_VARIABLE;
  }
  const segments = rest ? rest.split('\\').slice(1) : [];
  const onlyDrive = drive !== undefined || variable?.toLowerCase() === '%systemdrive%';
  if (!onlyDrive && segments.length === 0) return null;
  return segmentsProblem(os, segments);
};

// The path as Wazuh compares it: lowercase, Windows variables expanded, split into folders.
const segmentsOf = (os: FimOs, path: string): string[] => {
  const lower = path.toLowerCase();
  if (os === 'linux') return lower.split('/').slice(1);
  const expanded = lower.replace(
    /^%[^%\\]+%/,
    (variable) => WINDOWS_VARIABLES[variable] ?? variable,
  );
  return expanded.split('\\');
};

const wildcardRegex = (pattern: string): RegExp =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
  );

// One folder name against another that may hold wildcards (only SIEMple's paths do).
const sameSegment = (name: string, pattern: string): boolean =>
  hasWildcard(pattern) ? wildcardRegex(pattern).test(name) : name === pattern;

// Would an ignore (a prefix) hide `target` or a folder holding it? True when some path that
// `target` stands for starts with the ignore: /etc/sudo hides /etc/sudoers, /home/bob hides
// /home/*/.ssh.
const ignoreCovers = (ignore: string[], target: string[]): boolean => {
  if (ignore.length > target.length) return false;
  const last = ignore.length - 1;
  return ignore.every((segment, i) => {
    const pattern = target[i] as string;
    if (i < last) return sameSegment(segment, pattern);
    return hasWildcard(pattern) || pattern.startsWith(segment);
  });
};

// Is the ignore inside `target` (a folder SIEMple protects)? /etc/sudoers.d/x is.
const ignoreInside = (ignore: string[], target: string[]): boolean =>
  ignore.length > target.length &&
  target.every((pattern, i) => sameSegment(ignore[i] as string, pattern));

const DEFAULTS: Record<FimOs, { watched: string[]; protectedPaths: string[] }> = {
  linux: { watched: LINUX_WATCH.flatMap((g) => g.paths), protectedPaths: LINUX_PROTECTED },
  windows: { watched: WINDOWS_WATCH.flatMap((g) => g.paths), protectedPaths: WINDOWS_PROTECTED },
};

// Everything wrong with a set of entries, each tied to its list and position. Expects
// normalized paths.
export const fimExtrasProblems = (extras: FimExtras): IFimPathProblem[] => {
  const problems: IFimPathProblem[] = [];
  for (const os of FIM_OSES) {
    const defaults = DEFAULTS[os];
    const defaultWatched = new Set(defaults.watched.map((p) => segmentsOf(os, p).join('\0')));
    const ownWatched = extras[os].watch;

    for (const kind of FIM_LIST_KINDS) {
      const list = extras[os][kind];
      if (list.length > FIM_EXTRAS_LIMIT) {
        problems.push({ os, kind, index: null, message: FIM_MESSAGES.TOO_MANY(kind) });
      }
      const seen = new Set<string>();
      list.forEach((path, index) => {
        const add = (message: string) => problems.push({ os, kind, index, message });
        const own = fimPathProblem(os, kind, path);
        if (own) return add(own);
        const segments = segmentsOf(os, path);
        const key = segments.join('\0');
        if (seen.has(key)) return add(FIM_MESSAGES.DUPLICATE);
        seen.add(key);

        if (kind === 'watch') {
          if (defaultWatched.has(key)) add(FIM_MESSAGES.ALREADY_WATCHED);
          return;
        }
        // Every watched path may not be hidden whole; protected ones not in part either.
        const hidden =
          defaults.watched.find((p) => ignoreCovers(segments, segmentsOf(os, p))) ??
          defaults.protectedPaths.find((p) => {
            const target = segmentsOf(os, p);
            return ignoreCovers(segments, target) || ignoreInside(segments, target);
          });
        if (hidden) return add(FIM_MESSAGES.HIDES_DEFAULT(hidden));
        const mine = ownWatched.find((p) => ignoreCovers(segments, segmentsOf(os, p)));
        if (mine) add(FIM_MESSAGES.HIDES_OWN(mine));
      });
    }
  }
  return problems;
};

export const normalizeFimExtras = (extras: FimExtras): FimExtras => ({
  linux: {
    watch: extras.linux.watch.map((p) => normalizeFimPath('linux', p)),
    ignore: extras.linux.ignore.map((p) => normalizeFimPath('linux', p)),
  },
  windows: {
    watch: extras.windows.watch.map((p) => normalizeFimPath('windows', p)),
    ignore: extras.windows.ignore.map((p) => normalizeFimPath('windows', p)),
  },
});

// The entries safe to write, for stored rows that a newer rule would refuse: those with a problem
// are left out, and each list is cut to the limit. Leaving entries out never makes another one
// wrong, so one pass is enough.
export const usableFimExtras = (stored: FimExtras): FimExtras => {
  const extras = normalizeFimExtras(stored);
  const bad = new Set(
    fimExtrasProblems(extras)
      .filter((p) => p.index !== null)
      .map((p) => `${p.os}.${p.kind}.${p.index}`),
  );
  const keep = (os: FimOs, kind: FimListKind) =>
    extras[os][kind].filter((_, i) => !bad.has(`${os}.${kind}.${i}`)).slice(0, FIM_EXTRAS_LIMIT);
  return {
    linux: { watch: keep('linux', 'watch'), ignore: keep('linux', 'ignore') },
    windows: { watch: keep('windows', 'watch'), ignore: keep('windows', 'ignore') },
  };
};
