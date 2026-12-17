export interface IUninstallCommand {
  label: string;
  command: string;
}

// A bare `msiexec /x` hands control back at once (it is a GUI program), says nothing about how it
// went, and leaves C:\Program Files (x86)\ossec-agent behind. That folder makes the install command
// refuse to run ("already installed"), so removal has to finish the job and check it did:
// 1. stop the service and the tray app so nothing holds the files,
// 2. find the installed product in the registry (fast, unlike Win32_Product) and uninstall it,
//    waiting for the result so the exit code is known,
// 3. delete the service and the folder if the uninstaller left them, and say if it could not.
// The product is found by name, so the original .msi isn't needed. It also cleans up after an
// interrupted uninstall, when the registry entry is already gone but the files remain.
export const WINDOWS_UNINSTALL: IUninstallCommand = {
  label: 'Windows (PowerShell as Administrator)',
  command: [
    '& {',
    "  $ErrorActionPreference = 'Stop'",
    "  $service = 'WazuhSvc'",
    "  $dir = 'C:\\Program Files (x86)\\ossec-agent'",
    "  $uninstallKeys = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'",
    "  $product = Get-ItemProperty -Path $uninstallKeys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'Wazuh Agent' } | Select-Object -First 1",
    '  if (Get-Service -Name $service -ErrorAction SilentlyContinue) { Stop-Service -Name $service -Force -ErrorAction SilentlyContinue }',
    "  Get-Process -Name 'wazuh-agent', 'win32ui' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue",
    '  if ($product) {',
    "    $uninstall = Start-Process -FilePath 'msiexec.exe' -ArgumentList ('/x {0} /qn /norestart' -f $product.PSChildName) -Wait -PassThru",
    '    if ($uninstall.ExitCode -notin 0, 3010) {',
    "      Write-Warning ('The uninstaller exited with code {0}. Removing what is left by hand.' -f $uninstall.ExitCode)",
    '    }',
    '  }',
    '  if (Get-Service -Name $service -ErrorAction SilentlyContinue) { sc.exe delete $service | Out-Null }',
    '  if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }',
    '  if ((Get-Service -Name $service -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath $dir)) {',
    "    throw 'The agent could not be removed completely. Restart the computer, then run this command again.'",
    '  }',
    "  Write-Host 'Wazuh agent removed'",
    '}',
  ].join('\n'),
};

// Never delete /var/ossec on a Wazuh manager: it holds the agent keys, rules and every alert. The
// manager has wazuh-analysisd there; an agent never does.
const REFUSE_ON_MANAGER = [
  'if [ -e /var/ossec/bin/wazuh-analysisd ]; then',
  "  echo 'This machine runs a Wazuh manager, not just an agent. Nothing was removed.' >&2",
  '  exit 1',
  'fi',
];

// Stops the agent first so nothing holds its files, and removes /var/ossec at the end: the package
// manager leaves it behind on RPM systems (client.keys.rpmsave and the like), and the install
// command refuses to run while it exists. Checked in throwaway Debian 12 and Rocky 9 containers.
export const DEB_UNINSTALL: IUninstallCommand = {
  label: 'Debian / Ubuntu',
  command: [
    "sudo bash -euo pipefail <<'WAZUH_REMOVE'",
    ...REFUSE_ON_MANAGER,
    'systemctl disable --now wazuh-agent 2>/dev/null || true',
    'if dpkg -s wazuh-agent >/dev/null 2>&1; then',
    '  apt-get remove --purge -y wazuh-agent',
    'fi',
    'rm -rf /var/ossec',
    "echo 'Wazuh agent removed'",
    'WAZUH_REMOVE',
  ].join('\n'),
};

export const RPM_UNINSTALL: IUninstallCommand = {
  label: 'RHEL / Rocky / Fedora',
  command: [
    "sudo bash -euo pipefail <<'WAZUH_REMOVE'",
    ...REFUSE_ON_MANAGER,
    'systemctl disable --now wazuh-agent 2>/dev/null || true',
    'if rpm -q wazuh-agent >/dev/null 2>&1; then',
    '  if command -v dnf >/dev/null 2>&1; then dnf remove -y wazuh-agent; else yum remove -y wazuh-agent; fi',
    'fi',
    'rm -rf /var/ossec',
    "echo 'Wazuh agent removed'",
    'WAZUH_REMOVE',
  ].join('\n'),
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
