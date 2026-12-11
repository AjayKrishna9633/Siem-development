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

const watch = (paths: string[], diffs = false) =>
  `      <directories whodata="yes"${diffs ? ' report_changes="yes"' : ''}>${paths.join(',')}</directories>`;

const registry = (key: string) =>
  `      <windows_registry arch="both" report_changes="yes">${key}</windows_registry>`;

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

// Files whose content must never leave the host. Changes still alert, with hashes but no lines.
const LINUX_NO_DIFF = ['/etc/shadow', '/etc/shadow-', '/etc/gshadow', '/etc/gshadow-'];
const LINUX_NO_DIFF_PATTERN = '/.ssh/id_|^/etc/ssh/ssh_host_|^/etc/ssl/private/';

// Files the system rewrites on its own, none of which anything runs or reads as configuration.
// Persistence needs something to start the payload (cron, systemd, sudoers, profile scripts,
// authorized_keys), and every such file stays watched, so ignoring these hides no foothold.
// Wazuh's own defaults (mtab, adjtime, random-seed, *.log, *.swp) are kept by the agent and
// combine with these, so they aren't repeated.
const ACCOUNT_FILES = ['passwd', 'shadow', 'group', 'gshadow', 'subuid', 'subgid'];
const LINUX_IGNORE = [
  '/etc/ld.so.cache',
  '/etc/.pwd.lock',
  // shadow-utils locks each file while useradd / usermod / passwd run: created and deleted
  // within milliseconds, six rows per account change in the lab (Ubuntu and Rocky).
  ...ACCOUNT_FILES.map((name) => `/etc/${name}.lock`),
  // systemd's "/usr was updated" stamp, touched after package upgrades.
  '/etc/.updated',
  // LVM's metadata history, written on every volume change.
  '/etc/lvm/archive',
  '/etc/lvm/backup',
  // CUPS rewrites its subscriptions as they renew and keeps .O copies of old files.
  '/etc/cups/subscriptions.conf',
  '/etc/cups/subscriptions.conf.O',
  '/etc/cups/printers.conf.O',
];
// Copies the system makes of passwd, shadow and friends: they change with the originals.
const LINUX_IGNORE_PATTERN = ACCOUNT_FILES.map((name) => `^/etc/${name}-$`).join('|');

export const LINUX_FIM = [
  '    <syscheck>',
  watch(['/etc']),
  watch(LINUX_DIFF_PATHS, true),
  watch(['/var/spool/cron'], true),
  watch(['/root/.ssh', '/home/*/.ssh']),
  watch(['/root/.ssh/authorized_keys', '/home/*/.ssh/authorized_keys'], true),
  ...LINUX_IGNORE.map((path) => `      <ignore>${path}</ignore>`),
  `      <ignore type="sregex">${LINUX_IGNORE_PATTERN}</ignore>`,
  ...LINUX_NO_DIFF.map((path) => `      <nodiff>${path}</nodiff>`),
  `      <nodiff type="sregex">${LINUX_NO_DIFF_PATTERN}</nodiff>`,
  '    </syscheck>',
].join('\n');

// Windows Update's own scheduled tasks. The Update Orchestrator service (as the machine account,
// HOSTNAME$) rewrites their next run times many times a day. They are ignored by exact name, not
// as a folder: a new task dropped into UpdateOrchestrator is still reported as added, and so is
// every task anywhere else. What this gives up: an attacker who rewrites one of these named
// tasks to start a payload (T1053.005) isn't seen here. A name Windows doesn't use on a host
// matches nothing; one missing from this list stays visible as noise, never hidden.
const UPDATE_ORCHESTRATOR = '%WINDIR%\\System32\\Tasks\\Microsoft\\Windows\\UpdateOrchestrator';
const UPDATE_ORCHESTRATOR_TASKS = [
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
const WINDOWS_IGNORE = UPDATE_ORCHESTRATOR_TASKS.map((task) => `${UPDATE_ORCHESTRATOR}\\${task}`);

// Startup folders and scheduled tasks hold binary or UTF-16 files, so only hosts gets diffs.
// Registry keys are checked at each scan (Wazuh can't watch them live); report_changes shows the
// new value, such as the command a Run entry starts.
export const WINDOWS_FIM = [
  '    <syscheck>',
  watch([
    '%PROGRAMDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup',
    'C:\\Users\\*\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup',
    '%WINDIR%\\System32\\Tasks',
  ]),
  watch(['%WINDIR%\\System32\\drivers\\etc'], true),
  registry('HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'),
  registry('HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce'),
  registry('HKEY_USERS\\*\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'),
  registry('HKEY_USERS\\*\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce'),
  registry('HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon'),
  registry('HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows Defender\\Exclusions'),
  ...WINDOWS_IGNORE.map((path) => `      <ignore>${path}</ignore>`),
  '    </syscheck>',
].join('\n');

// Bump when the content changes, so the audit entry says which version agents now get.
// Installs pick a new block up by themselves: the job compares the block's content, not this
// number, at start and every hour.
// 2: file integrity watching added.
// 3: noisy files ignored (account-file locks and other system rewrites on Linux, Windows
//    Update's own scheduled tasks on Windows).
export const BASELINE_VERSION = 3;

export const BASELINE_BLOCK = [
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
  LINUX_FIM,
  '</agent_config>',
  // The Windows agent already reads Application, Security and System. These add PowerShell,
  // Defender and, where it's installed, Sysmon.
  '<agent_config os="Windows">',
  eventChannel('Microsoft-Windows-PowerShell/Operational'),
  eventChannel('Microsoft-Windows-Windows Defender/Operational'),
  eventChannel('Microsoft-Windows-Sysmon/Operational'),
  WINDOWS_FIM,
  '</agent_config>',
  END_LINE,
].join('\n');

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
