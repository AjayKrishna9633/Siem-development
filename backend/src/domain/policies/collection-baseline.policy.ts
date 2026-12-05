// SIEMple's baseline log collection for agents, kept in the 'default' Wazuh group's shared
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

// Bump when the content changes, so the audit entry says which version agents now get.
export const BASELINE_VERSION = 1;

export const BASELINE_BLOCK = [
  START_LINE,
  `<!-- Version ${BASELINE_VERSION}. To change what agents collect, add your own <agent_config> outside this block. -->`,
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
  '</agent_config>',
  // The Windows agent already reads Application, Security and System. These add PowerShell,
  // Defender and, where it's installed, Sysmon.
  '<agent_config os="Windows">',
  eventChannel('Microsoft-Windows-PowerShell/Operational'),
  eventChannel('Microsoft-Windows-Windows Defender/Operational'),
  eventChannel('Microsoft-Windows-Sysmon/Operational'),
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
