import type { AgentArch, AgentOs, AgentStatus } from '../types/agent.types.ts';

// Same rule as the server, which rejects anything else.
export const AGENT_IDENTIFIER_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
export const AGENT_NAME_RULE = 'Letters, digits, dots, hyphens and underscores only (1 to 64).';

export const ENROLLMENT_POLL_MS = 5_000;
export const ENROLLMENT_TIMEOUT_MS = 120_000;

export const DEFAULT_GROUP = 'default';

export const OS_OPTIONS: readonly { value: AgentOs; label: string; detail: string }[] = [
  { value: 'windows', label: 'Windows', detail: 'MSI, PowerShell as Administrator' },
  { value: 'linux-deb', label: 'Linux (DEB)', detail: 'Debian, Ubuntu' },
  { value: 'linux-rpm', label: 'Linux (RPM)', detail: 'RHEL, Rocky, Alma, Fedora' },
];

export const ARCH_OPTIONS: readonly AgentArch[] = ['x86_64', 'arm64'];

export const SHELL_LABEL: Readonly<Record<AgentOs, string>> = {
  windows: 'Windows PowerShell, run as Administrator',
  'linux-deb': 'Terminal (asks for your sudo password)',
  'linux-rpm': 'Terminal (asks for your sudo password)',
};

export const STATUS_LABEL: Readonly<Record<AgentStatus, string>> = {
  active: 'Active',
  disconnected: 'Disconnected',
  pending: 'Pending',
  never_connected: 'Never connected',
};

export interface ITroubleshootingTip {
  title: string;
  detail: string;
}

// Shown when no agent has registered yet: the install may not have run, or may have failed, or the
// machine cannot reach the server.
export const NOT_REGISTERED_TIPS: readonly ITroubleshootingTip[] = [
  {
    title: 'Ports blocked',
    detail:
      'The agent needs TCP 1514 and 1515 on the SIEMple server. A firewall, or Wi-Fi with client isolation (common on guest and office networks), blocks them. Run the connectivity check from the previous step on the agent machine.',
  },
  {
    title: 'Not run as administrator',
    detail:
      'On Windows, open PowerShell with "Run as administrator". On Linux, run the command in a terminal where you can use sudo.',
  },
  {
    title: 'An old agent is installed',
    detail:
      'The command stops if a Wazuh agent is already there. Uninstall it first (Windows: Apps > Wazuh Agent > Uninstall; Linux: sudo apt-get purge wazuh-agent or sudo dnf remove wazuh-agent), then run the command again.',
  },
  {
    title: 'Wrong server address',
    detail:
      'The command connects to the address in WAZUH_PUBLIC_ADDRESS. If the agent machine reaches this server by another IP or name, or the server got a new IP address, change that setting and generate a new command.',
  },
  {
    title: 'Slow or blocked download',
    detail:
      'The command downloads the agent from packages.wazuh.com first. On a slow connection this takes a few minutes, and on a network that blocks the site it never finishes. Wait for the command to print its result before running it again.',
  },
];

// Shown when the agent has registered but is not sending data yet. It reached port 1515, so the
// address and the enrollment password are fine; what is left is how it talks to the server.
export const NOT_CONNECTED_TIPS: readonly ITroubleshootingTip[] = [
  {
    title: 'Port 1514 is blocked',
    detail:
      'The agent registers over TCP 1515 but sends its data over TCP 1514. A firewall that allows one and blocks the other leaves it registered and never connected. Run the connectivity check from the previous step on the agent machine.',
  },
  {
    title: 'The agent service is not running',
    detail:
      'On Windows run Get-Service WazuhSvc, on Linux run systemctl status wazuh-agent. If it is stopped, start it, then read the end of the agent log for the reason.',
  },
  {
    title: 'It can take a minute',
    detail:
      'A new agent usually connects within a minute of registering. If the clock on the agent machine is far off, or the machine is asleep or offline, it takes longer.',
  },
];

export type InstallErrorHelp = 'uninstall' | 'connectivity' | 'log';

export interface IInstallError {
  // What the command printed, as the person sees it.
  message: string;
  cause: string;
  fix: string;
  // A command worth showing with the fix.
  show?: InstallErrorHelp;
  // Only offered for this kind of machine; offered for all when missing.
  windowsOnly?: boolean;
}

// The failures the install command reports itself. Written against its own messages, so keep them
// in step with shared/agent-install/enroll-command.ts on the server.
export const INSTALL_ERRORS: readonly IInstallError[] = [
  {
    message: 'A Wazuh agent is already installed',
    cause:
      'An agent from an earlier install is still on this machine. Removing an agent in SIEMple does not uninstall it.',
    fix: 'Uninstall it with the command below, then run the install command again.',
    show: 'uninstall',
  },
  {
    message: 'Cannot reach … on port 1514 (or 1515)',
    cause: 'This machine cannot open a connection to the SIEMple server. Nothing was installed.',
    fix: 'Check that it is on the same network as the server, that the server address in the command is still right (it changes if the server gets a new IP address), and that no firewall blocks TCP 1514 and 1515. Retest with:',
    show: 'connectivity',
  },
  {
    message: 'Cannot reach packages.wazuh.com on port 443',
    cause: 'This machine has no access to the Wazuh download site. Nothing was installed.',
    fix: 'Allow outbound HTTPS to packages.wazuh.com, or use a network with internet access, then run the command again.',
  },
  {
    message: 'The Wazuh agent installer failed with exit code …',
    cause:
      'The Windows installer stopped before it finished. This is usually because PowerShell was not run as Administrator, or another installation was running.',
    fix: 'Close PowerShell, open it again with "Run as administrator", wait for any other installer to finish, and run the command again.',
    windowsOnly: true,
  },
  {
    message: 'Something else',
    cause: 'The agent writes what went wrong to its own log.',
    fix: 'Show the last lines of the log on the machine with:',
    show: 'log',
  },
];

// How often the pending links list refreshes while the page is visible.
export const PENDING_LINKS_REFRESH_MS = 15_000;
