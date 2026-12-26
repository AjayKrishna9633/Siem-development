import type { IFimWatchGroup } from '../types/fim-settings.types.ts';

// Text files where seeing the changed lines matters and nothing secret is inside.
export const LINUX_DIFF_PATHS = [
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

// Windows Update's own scheduled tasks. The Update Orchestrator service (as the machine account,
// HOSTNAME$) rewrites their next run times many times a day. They are ignored by exact name with
// an anchored sregex, not a plain <ignore>: a plain entry is a prefix, so "Schedule Work" would
// also hide an attacker's "Schedule Work Updater". A new task in UpdateOrchestrator, or anywhere
// else, is still reported. What this gives up: an attacker who rewrites one of these named tasks
// to start a payload (T1053.005) isn't seen here.
// sregex isn't expanded or lowercased, so the folder is written out as the agent has it: expanded
// and lowercase. If a host's Windows folder isn't C:\Windows, or the agent sees the path in
// another case, the pattern matches nothing and the noise stays visible; nothing is hidden.
export const UPDATE_ORCHESTRATOR =
  'c:\\windows\\system32\\tasks\\microsoft\\windows\\updateorchestrator';

export const COLLECTION_BASELINE_GROUP = 'default';

export const BASELINE_START = 'SIEMple baseline: start';

export const BASELINE_END = 'SIEMple baseline: end';

export const LINUX_WATCH: readonly IFimWatchGroup[] = [
  { paths: ['/etc'], diffs: false },
  { paths: LINUX_DIFF_PATHS, diffs: true },
  { paths: ['/var/spool/cron'], diffs: true },
  { paths: ['/root/.ssh', '/home/*/.ssh'], diffs: false },
  { paths: ['/root/.ssh/authorized_keys', '/home/*/.ssh/authorized_keys'], diffs: true },
];

// Files whose content must never leave the host. Changes still alert, with hashes but no lines.
export const LINUX_NO_DIFF = ['/etc/shadow', '/etc/shadow-', '/etc/gshadow', '/etc/gshadow-'];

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

// How often Windows agents run a full scan. Wazuh has no registry-only interval: <frequency>
// drives one scheduled scan of files and registry together, including the agent's own defaults
// (all of HKLM\System\CurrentControlSet\Services and HKLM\Security). Hourly instead of Wazuh's
// 12 hours, so a Run-key change shows within the hour. Measured on a Windows 11 agent: clean
// scans took 60, 61 and 93 seconds, with no noticeable CPU load. Linux keeps the agent's own
// frequency: it has no registry, and its default scan covers the large /usr/bin and /boot trees.
// A shared agent.conf value replaces the one in the agent's ossec.conf (Wazuh docs; lab
// checklist section 13 checks it on an agent).
export const WINDOWS_SCAN_FREQUENCY_SECONDS = 3600;

// Bump when SIEMple's own content changes, so the audit entry says which version agents now get.
// An administrator's entries don't change it. Installs pick a new block up by themselves: the job
// compares the block's content, not this number, at start and every hour.
// 2: file integrity watching added.
// 3: noisy files ignored (account-file locks and other system rewrites on Linux, Windows
//    Update's own scheduled tasks on Windows), and an administrator's extra paths.
// 4: Windows agents scan hourly instead of every 12 hours.
export const BASELINE_VERSION = 4;
