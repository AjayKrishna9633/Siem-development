import type { FimListKind } from '../types/fim-settings.types.ts';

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

export const DIFF_PACKAGE = 'diffutils';
