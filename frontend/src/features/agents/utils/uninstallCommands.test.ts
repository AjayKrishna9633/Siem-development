import { describe, expect, it } from 'vitest';
import {
  DEB_UNINSTALL,
  RPM_UNINSTALL,
  WINDOWS_UNINSTALL,
  uninstallCommandsFor,
} from './uninstallCommands.ts';

describe('Windows uninstall command', () => {
  const { command } = WINDOWS_UNINSTALL;

  it('finds the product in the registry, not through the slow Win32_Product', () => {
    expect(command).toContain('CurrentVersion\\Uninstall');
    expect(command).toContain("$_.DisplayName -eq 'Wazuh Agent'");
    expect(command).not.toContain('Win32_Product');
  });

  it('waits for the uninstaller instead of handing the prompt back at once', () => {
    expect(command).toMatch(/Start-Process -FilePath 'msiexec\.exe'.*-Wait -PassThru/);
    expect(command).toContain('/x {0} /qn /norestart');
  });

  it('stops the service and the tray app before uninstalling', () => {
    expect(command.indexOf('Stop-Service')).toBeGreaterThan(-1);
    expect(command.indexOf('Stop-Service')).toBeLessThan(command.indexOf('msiexec.exe'));
    expect(command).toContain("'wazuh-agent', 'win32ui'");
  });

  it('removes the service and folder the uninstaller leaves behind, and checks it worked', () => {
    // The install command refuses to run while either exists.
    expect(command).toContain('sc.exe delete $service');
    expect(command).toContain("'C:\\Program Files (x86)\\ossec-agent'");
    expect(command).toContain('Remove-Item -LiteralPath $dir -Recurse -Force');
    expect(command).toContain('throw ');
    expect(command.trimEnd().endsWith('}')).toBe(true);
  });

  it('says when it is done', () => {
    expect(command).toContain("Write-Host 'Wazuh agent removed'");
  });
});

describe.each([
  ['Debian', DEB_UNINSTALL],
  ['RPM', RPM_UNINSTALL],
])('%s uninstall command', (_name, { command }) => {
  it('refuses to touch a machine that runs a Wazuh manager', () => {
    expect(command).toContain('/var/ossec/bin/wazuh-analysisd');
    expect(command.indexOf('wazuh-analysisd')).toBeLessThan(command.indexOf('rm -rf /var/ossec'));
  });

  it('stops the agent, then removes /var/ossec so the install command can run again', () => {
    expect(command).toContain('systemctl disable --now wazuh-agent');
    expect(command).toContain('rm -rf /var/ossec');
    expect(command).toContain("echo 'Wazuh agent removed'");
  });

  it('only calls the package manager when the package is installed, so a re-run succeeds', () => {
    expect(command).toMatch(/(dpkg -s|rpm -q) wazuh-agent/);
  });

  it('runs as one block, so pasting it cannot run half of it', () => {
    expect(command.startsWith("sudo bash -euo pipefail <<'WAZUH_REMOVE'")).toBe(true);
    expect(command.endsWith('WAZUH_REMOVE')).toBe(true);
  });
});

describe('uninstallCommandsFor', () => {
  it.each([
    ['windows', [WINDOWS_UNINSTALL]],
    ['ubuntu', [DEB_UNINSTALL]],
    ['rocky', [RPM_UNINSTALL]],
    [null, [WINDOWS_UNINSTALL, DEB_UNINSTALL, RPM_UNINSTALL]],
  ])('picks the command for %s', (platform, expected) => {
    expect(uninstallCommandsFor(platform)).toEqual(expected);
  });
});
