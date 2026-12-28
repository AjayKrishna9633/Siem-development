// SIEMple's baseline log collection and file watching for agents, kept in the 'default' Wazuh group's shared
// agent.conf. Wazuh pushes that file to every agent in the group, which reloads within seconds.
//
// The baseline sits between two marker comments. Only that block is SIEMple's: everything else in
// agent.conf is the admin's and is never changed. Wazuh reformats the file when it saves it
// (indents it, drops blank lines) but keeps comments, so the markers survive.
//
// Why it's needed: the Wazuh installer only adds log files that exist at install time, so logs
// that appear later, such as auditd's, are never read. A file listed both here and in the agent's
// own ossec.conf is read once (Wazuh logs "is duplicated" and keeps one reader), and a file a
// host doesn't have is skipped.
//
// auth.log, secure, syslog and messages must stay out. Since 4.9 the installer makes the agent read
// the systemd journal instead, which has the same lines, so listing the files stored every login
// twice and let Wazuh's brute-force rules fire at half the tries. Without a journal it adds them
// itself. Journald doesn't belong here either: agents upgraded from before 4.9 still read the files.

import { emptyFimExtras, type FimExtras, type IFimPathLists } from '../types/fim-settings.types.ts';
import {
  BASELINE_END,
  BASELINE_START,
  BASELINE_VERSION,
  LINUX_IGNORE,
  LINUX_IGNORE_PATTERN,
  LINUX_NO_DIFF,
  LINUX_WATCH,
  WINDOWS_IGNORE_PATTERN,
  WINDOWS_REGISTRY,
  WINDOWS_SCAN_FREQUENCY_SECONDS,
  WINDOWS_WATCH,
} from '../constants/fim-baseline.ts';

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

const LINUX_NO_DIFF_PATTERN = '/.ssh/id_|^/etc/ssh/ssh_host_|^/etc/ssl/private/';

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

// The block for the given administrator entries, which must already have passed
// usableFimExtras (fim-paths.policy.ts).
export const buildBaselineBlock = (extras: FimExtras = emptyFimExtras()): string =>
  [
    START_LINE,
    `<!-- Version ${BASELINE_VERSION}. To change what agents collect or watch, add your own <agent_config> outside this block. -->`,
    // Package changes and the kernel audit log. Logins, sudo, SSH and service messages come from
    // the agent's own configuration (see the top of this file).
    '<agent_config os="Linux">',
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
