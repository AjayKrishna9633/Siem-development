// SIEMple's baseline log collection and file watching for agents, kept in the 'default' Wazuh group's shared
// agent.conf. Wazuh pushes that file to every agent in the group, which reloads within seconds.
//
// The baseline sits between two marker comments. Only that block is SIEMple's: everything else in
// agent.conf is the admin's and is never changed. Wazuh reformats the file when it saves it
// (indents it, drops blank lines) but keeps comments, so the markers survive.
//
// Why it's needed: the Wazuh installer only adds log files that exist at install time, so an
// agent on a minimal host may collect almost nothing (tests/fixtures/wazuh-alerts/README.md). A
// file listed both here and in the agent's own ossec.conf is read once (Wazuh logs "is
// duplicated" and keeps one reader), and a file a host doesn't have is skipped.

import { emptyFimExtras, type FimExtras, type IFimPathLists } from '../types/fim-settings.types.ts';

export const COLLECTION_BASELINE_GROUP = 'default';

export const BASELINE_START = 'SIEMple baseline: start';
export const BASELINE_END = 'SIEMple baseline: end';

const START_LINE = `<!-- ${BASELINE_START}. Managed by SIEMple: anything between these two lines is replaced. -->`;
const END_LINE = `<!-- ${BASELINE_END} -->`;

const syslogFile = (location: string) => `    <localfile>
      <log_format>syslog</log_format>
      <location>${location}</location>
    </localfile>`;

const eventChannel = (channel: string) => `    <localfile>
      <location>${channel}</location>
      <log_format>eventchannel</log_format>
    </localfile>`;

// File integrity (syscheck). How Wazuh 4.14 combines this with the agent's own ossec.conf, checked
// on real agents (tests/fixtures/wazuh-syscheck/README.md):
// - A path listed here and in ossec.conf gets the options given here; the agent's other paths,
//   its scan frequency and its ignore / nodiff lists stay, and these lists are added to them.
// - When paths overlap, the most specific entry's options apply: /etc is watched without diffs,
//   /etc/ssh/sshd_config inside it with them.
// - A path that doesn't exist yet is accepted and reported as added when it appears.
// - Wildcards (/home/*/.ssh) are expanded when the agent starts and at each scan, so a new user's
//   folder is watched from the next scan (or Scan now).
// - whodata records who made the change: always on Windows, on Linux only where auditd runs.
//   Without auditd the agent logs a warning and watches in real time, without the user.
// - sregex is Wazuh's simple pattern: ^, $ and | only, no groups or character classes.
// - A plain <ignore> matches the START of a path, ignoring case (strncasecmp in Wazuh 4.14's
//   fim_check_ignore): /etc/sudo would also hide /etc/sudoers. On Windows it is expanded
//   (%WINDIR%) and lowercased first. An sregex <ignore> is neither expanded nor lowercased, and
//   is matched against the path as the agent has it, which Windows agents lowercase.

// One <directories> entry: the paths and whether changed lines are kept.
export interface IFimWatchGroup {
  paths: readonly string[];
  diffs: boolean;
}

// Text files where seeing the changed lines matters and nothing secret is inside.
const LINUX_DIFF_PATHS = [
  '/etc/ssh/sshd_config',
  '/etc/ssh/sshd_config.d',
  '/etc/sudoers',
  '/etc/sudoers.d',
  '/etc/passwd',
  '/etc/group',
  '/etc/hosts',
  '/etc/crontab',
  '/etc/anacrontab',
  '/etc/cron.d',
  '/etc/cron.hourly',
  '/etc/cron.daily',
  '/etc/cron.weekly',
  '/etc/cron.monthly',
  '/etc/pam.d',
  '/etc/ld.so.preload',
  '/etc/systemd/system',
  '/etc/profile',
  '/etc/profile.d',
  '/etc/bash.bashrc',
  '/etc/rc.local',
];

export const LINUX_WATCH: readonly IFimWatchGroup[] = [
  { paths: ['/etc'], diffs: false },
  { paths: LINUX_DIFF_PATHS, diffs: true },
  { paths: ['/var/spool/cron'], diffs: true },
  { paths: ['/root/.ssh', '/home/*/.ssh'], diffs: false },
  { paths: ['/root/.ssh/authorized_keys', '/home/*/.ssh/authorized_keys'], diffs: true },
];

// Files whose content must never leave the host. Changes still alert, with hashes but no lines.
export const LINUX_NO_DIFF = ['/etc/shadow', '/etc/shadow-', '/etc/gshadow', '/etc/gshadow-'];
const LINUX_NO_DIFF_PATTERN = '/.ssh/id_|^/etc/ssh/ssh_host_|^/etc/ssl/private/';

// Files the system rewrites on its own, none of which anything runs or reads as configuration.
// Persistence needs something to start the payload (cron, systemd, sudoers, profile scripts,
// authorized_keys), and every such file stays watched, so ignoring these hides no foothold.
// Being prefixes (see above) they also cover names that start with them, such as
// /etc/passwd.lock.bak; nothing reads those either. Wazuh's own defaults (mtab, adjtime,
// random-seed, *.log, *.swp) are kept by the agent and combine with these, so they aren't repeated.
export const LINUX_ACCOUNT_FILES = ['passwd', 'shadow', 'group', 'gshadow', 'subuid', 'subgid'];
export const LINUX_IGNORE = [
  '/etc/ld.so.cache',
  '/etc/.pwd.lock',
  // shadow-utils locks each file while useradd / usermod / passwd run: created and deleted
  // within milliseconds, six rows per account change in the lab (Ubuntu and Rocky).
  ...LINUX_ACCOUNT_FILES.map((name) => `/etc/${name}.lock`),
  // systemd's "/usr was updated" stamp, touched after package upgrades.
  '/etc/.updated',
  // LVM's metadata history, written on every volume change.
  '/etc/lvm/archive',
  '/etc/lvm/backup',
  // CUPS rewrites its subscriptions as they renew and keeps .O copies of old files.
  '/etc/cups/subscriptions.conf',
  '/etc/cups/printers.conf.O',
];
// Copies the system makes of passwd, shadow and friends: they change with the originals.
export const LINUX_IGNORE_PATTERN = LINUX_ACCOUNT_FILES.map((name) => `^/etc/${name}-$`).join('|');

// Startup folders and scheduled tasks hold binary or UTF-16 files, so only hosts gets diffs.
export const WINDOWS_WATCH: readonly IFimWatchGroup[] = [
  {
    paths: [
      '%PROGRAMDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup',
      'C:\\Users\\*\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup',
      '%WINDIR%\\System32\\Tasks',
    ],
    diffs: false,
  },
  { paths: ['%WINDIR%\\System32\\drivers\\etc'], diffs: true },
];

// Registry keys are checked at each scan (Wazuh can't watch them live); report_changes shows the
// new value, such as the command a Run entry starts.
export const WINDOWS_REGISTRY = [
  'HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
  'HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce',
  'HKEY_USERS\\*\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
  'HKEY_USERS\\*\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce',
  'HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon',
  'HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows Defender\\Exclusions',
];

// Windows Update's own scheduled tasks. The Update Orchestrator service (as the machine account,
// HOSTNAME$) rewrites their next run times many times a day. They are ignored by exact name with
// an anchored sregex, not a plain <ignore>: a plain entry is a prefix, so "Schedule Work" would
// also hide an attacker's "Schedule Work Updater". A new task in UpdateOrchestrator, or anywhere
// else, is still reported. What this gives up: an attacker who rewrites one of these named tasks
// to start a payload (T1053.005) isn't seen here.
// sregex isn't expanded or lowercased, so the folder is written out as the agent has it: expanded
// and lowercase. If a host's Windows folder isn't C:\Windows, or the agent sees the path in
// another case, the pattern matches nothing and the noise stays visible; nothing is hidden.
const UPDATE_ORCHESTRATOR = 'c:\\windows\\system32\\tasks\\microsoft\\windows\\updateorchestrator';
export const UPDATE_ORCHESTRATOR_TASKS = [
  'Schedule Scan',
  'Schedule Scan Static Task',
  'Schedule Maintenance Work',
  'Schedule Wake To Work',
  'Schedule Work',
  'Start Oobe Expedite Work',
  'StartOobeAppsScan_LicenseAccepted',
  'StartOobeAppsScanAfterUpdate',
  'USO_UxBroker',
  'UUS Failover Task',
  'Reboot_AC',
  'Reboot_Battery',
  'Report policies',
  'UpdateModelTask',
  'Universal Orchestrator Start',
  'Universal Orchestrator Idle Start',
];
export const WINDOWS_IGNORE_PATTERN = UPDATE_ORCHESTRATOR_TASKS.map(
  (task) => `^${UPDATE_ORCHESTRATOR}\\${task.toLowerCase()}$`,
).join('|');

// Paths whose hiding would hide persistence or access: an administrator's ignore may not cover
// any of them, nor anything inside them (fim-paths.policy.ts). SIEMple's broader watched folders
// (/etc) may not be covered either, but folders inside them can be ignored.
export const LINUX_PROTECTED = [
  ...LINUX_WATCH.flatMap((group) => group.paths).filter((path) => path !== '/etc'),
  ...LINUX_NO_DIFF,
  '/etc/ssh',
  '/etc/ssl',
  '/etc/security',
  '/etc/sysctl.conf',
  '/etc/sysctl.d',
  '/etc/modprobe.d',
  '/etc/environment',
  '/etc/nsswitch.conf',
  '/etc/resolv.conf',
  '/etc/rc.d',
  '/etc/init.d',
  '/etc/xdg/autostart',
];
export const WINDOWS_PROTECTED = WINDOWS_WATCH.flatMap((group) => group.paths);

// Text inside an element. Paths are validated before they get here (fim-paths.policy.ts); this
// is the second guard against breaking out of the element.
const xmlText = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const watch = (paths: readonly string[], diffs = false) =>
  `      <directories whodata="yes"${diffs ? ' report_changes="yes"' : ''}>${paths.map(xmlText).join(',')}</directories>`;

const ignore = (path: string) => `      <ignore>${xmlText(path)}</ignore>`;

const registry = (key: string) =>
  `      <windows_registry arch="both" report_changes="yes">${key}</windows_registry>`;

// An administrator's entries, after SIEMple's: one <directories> per path (a comma would split
// it), whodata and no diffs. Nothing is written when there are none.
const adminEntries = (extras: IFimPathLists): string[] =>
  extras.watch.length + extras.ignore.length === 0
    ? []
    : [
        '      <!-- Added by an administrator in SIEMple: Settings, File integrity -->',
        ...extras.watch.map((path) => watch([path])),
        ...extras.ignore.map(ignore),
      ];

export const linuxFim = (extras: IFimPathLists = emptyFimExtras().linux): string =>
  [
    '    <syscheck>',
    ...LINUX_WATCH.map((group) => watch(group.paths, group.diffs)),
    ...LINUX_IGNORE.map(ignore),
    `      <ignore type="sregex">${LINUX_IGNORE_PATTERN}</ignore>`,
    ...LINUX_NO_DIFF.map((path) => `      <nodiff>${path}</nodiff>`),
    `      <nodiff type="sregex">${LINUX_NO_DIFF_PATTERN}</nodiff>`,
    ...adminEntries(extras),
    '    </syscheck>',
  ].join('\n');

// How often Windows agents run a full scan. Wazuh has no registry-only interval: <frequency>
// drives one scheduled scan of files and registry together, including the agent's own defaults
// (all of HKLM\System\CurrentControlSet\Services and HKLM\Security). Hourly instead of Wazuh's
// 12 hours, so a Run-key change shows within the hour. Measured on a Windows 11 agent: clean
// scans took 60, 61 and 93 seconds, with no noticeable CPU load. Linux keeps the agent's own
// frequency: it has no registry, and its default scan covers the large /usr/bin and /boot trees.
// A shared agent.conf value replaces the one in the agent's ossec.conf (Wazuh docs; lab
// checklist section 13 checks it on an agent).
export const WINDOWS_SCAN_FREQUENCY_SECONDS = 3600;

export const windowsFim = (extras: IFimPathLists = emptyFimExtras().windows): string =>
  [
    '    <syscheck>',
    `      <frequency>${WINDOWS_SCAN_FREQUENCY_SECONDS}</frequency>`,
    ...WINDOWS_WATCH.map((group) => watch(group.paths, group.diffs)),
    ...WINDOWS_REGISTRY.map(registry),
    `      <ignore type="sregex">${WINDOWS_IGNORE_PATTERN}</ignore>`,
    ...adminEntries(extras),
    '    </syscheck>',
  ].join('\n');

export const LINUX_FIM = linuxFim();
export const WINDOWS_FIM = windowsFim();

// Bump when SIEMple's own content changes, so the audit entry says which version agents now get.
// An administrator's entries don't change it. Installs pick a new block up by themselves: the job
// compares the block's content, not this number, at start and every hour.
// 2: file integrity watching added.
// 3: noisy files ignored (account-file locks and other system rewrites on Linux, Windows
//    Update's own scheduled tasks on Windows), and an administrator's extra paths.
// 4: Windows agents scan hourly instead of every 12 hours.
export const BASELINE_VERSION = 4;

// The block for the given administrator entries, which must already have passed
// usableFimExtras (fim-paths.policy.ts).
export const buildBaselineBlock = (extras: FimExtras = emptyFimExtras()): string =>
  [
    START_LINE,
    `<!-- Version ${BASELINE_VERSION}. To change what agents collect or watch, add your own <agent_config> outside this block. -->`,
    // Logins, sudo, SSH and service messages (Debian/Ubuntu and RHEL-family names), the kernel
    // audit log, and package changes.
    '<agent_config os="Linux">',
    syslogFile('/var/log/auth.log'),
    syslogFile('/var/log/secure'),
    syslogFile('/var/log/syslog'),
    syslogFile('/var/log/messages'),
    syslogFile('/var/log/dpkg.log'),
    `    <localfile>
      <log_format>audit</log_format>
      <location>/var/log/audit/audit.log</location>
    </localfile>`,
    linuxFim(extras.linux),
    '</agent_config>',
    // The Windows agent already reads Application, Security and System. These add PowerShell,
    // Defender and, where it's installed, Sysmon.
    '<agent_config os="Windows">',
    eventChannel('Microsoft-Windows-PowerShell/Operational'),
    eventChannel('Microsoft-Windows-Windows Defender/Operational'),
    eventChannel('Microsoft-Windows-Sysmon/Operational'),
    windowsFim(extras.windows),
    '</agent_config>',
    END_LINE,
  ].join('\n');

export const BASELINE_BLOCK = buildBaselineBlock();

export type BaselineMerge =
  | { status: 'unchanged' }
  | { status: 'updated'; content: string; previous: 'absent' | 'outdated' }
  // The markers are there but broken (one missing, or in the wrong order): left for an admin.
  | { status: 'conflict'; reason: string };

// Whitespace-insensitive, so Wazuh's reformatting doesn't count as a change.
const normalize = (block: string): string =>
  block
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

// Puts the baseline into agent.conf: replaces the marked block, or adds it at the end.
export const mergeBaseline = (
  current: string,
  baseline: string = BASELINE_BLOCK,
): BaselineMerge => {
  const lines = current.split('\n');
  const starts = lines.flatMap((l, i) => (l.includes(BASELINE_START) ? [i] : []));
  const ends = lines.flatMap((l, i) => (l.includes(BASELINE_END) ? [i] : []));

  if (starts.length === 0 && ends.length === 0) {
    const kept = current.replace(/\s+$/, '');
    return {
      status: 'updated',
      content: `${kept ? `${kept}\n\n` : ''}${baseline}\n`,
      previous: 'absent',
    };
  }
  if (starts.length !== 1 || ends.length !== 1) {
    return {
      status: 'conflict',
      reason: 'the SIEMple markers are missing, repeated or incomplete',
    };
  }
  const [start, end] = [starts[0] as number, ends[0] as number];
  if (end < start)
    return { status: 'conflict', reason: 'the SIEMple end marker comes before its start' };

  const existing = lines.slice(start, end + 1).join('\n');
  if (normalize(existing) === normalize(baseline)) return { status: 'unchanged' };

  const before = lines.slice(0, start).join('\n').replace(/\s+$/, '');
  const after = lines
    .slice(end + 1)
    .join('\n')
    .replace(/^\s+/, '');
  return {
    status: 'updated',
    content: [before, baseline, after].filter(Boolean).join('\n') + '\n',
    previous: 'outdated',
  };
};
