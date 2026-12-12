export interface IUninstallCommand {
  label: string;
  command: string;
}

// Finds the installed Wazuh Agent package by name, so the original .msi isn't needed. Listing
// Win32_Product is slow (it can take a minute) but works on every supported Windows.
export const WINDOWS_UNINSTALL: IUninstallCommand = {
  label: 'Windows (PowerShell as Administrator)',
  command:
    'msiexec.exe /x (Get-CimInstance Win32_Product -Filter "Name=\'Wazuh Agent\'").IdentifyingNumber /qn',
};

export const DEB_UNINSTALL: IUninstallCommand = {
  label: 'Debian / Ubuntu',
  command: 'sudo apt-get remove --purge wazuh-agent',
};

export const RPM_UNINSTALL: IUninstallCommand = {
  label: 'RHEL / Rocky / Fedora',
  command: 'sudo dnf remove wazuh-agent',
};

// Wazuh's os.platform values for each package family.
const DEB_PLATFORMS = new Set(['ubuntu', 'debian', 'linuxmint', 'kali', 'raspbian', 'pop']);
const RPM_PLATFORMS = new Set(['rhel', 'centos', 'rocky', 'almalinux', 'ol', 'fedora', 'amzn']);

// The command for the agent's platform, or all three when it isn't known.
export const uninstallCommandsFor = (platform: string | null): IUninstallCommand[] => {
  const p = platform?.toLowerCase() ?? '';
  if (p === 'windows') return [WINDOWS_UNINSTALL];
  if (DEB_PLATFORMS.has(p)) return [DEB_UNINSTALL];
  if (RPM_PLATFORMS.has(p)) return [RPM_UNINSTALL];
  return [WINDOWS_UNINSTALL, DEB_UNINSTALL, RPM_UNINSTALL];
};
