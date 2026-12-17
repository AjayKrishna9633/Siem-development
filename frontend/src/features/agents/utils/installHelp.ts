import type { AgentOs } from '../types/agent.types.ts';
import { uninstallCommandsFor, type IUninstallCommand } from './uninstallCommands.ts';

// The Wazuh platform name uninstallCommandsFor expects, for the OS the command was made for.
const PLATFORM: Readonly<Record<AgentOs, string>> = {
  windows: 'windows',
  'linux-deb': 'debian',
  'linux-rpm': 'rhel',
};

export const uninstallCommandForOs = (os: AgentOs): IUninstallCommand[] =>
  uninstallCommandsFor(PLATFORM[os]);

// The agent's own log: where it writes why it could not start or could not reach the server.
export const agentLogCommand = (os: AgentOs): IUninstallCommand =>
  os === 'windows'
    ? {
        label: 'Windows (PowerShell as Administrator)',
        command: 'Get-Content "C:\\Program Files (x86)\\ossec-agent\\ossec.log" -Tail 30',
      }
    : { label: 'Terminal', command: 'sudo tail -n 30 /var/ossec/logs/ossec.log' };
