# Lab checklist: adding a Windows agent end to end

A manual test of **Agents → Add agent** on two machines: the **SIEMple server** (running the stack from this branch) and the **Agent PC** (Windows, which still has an old Wazuh agent from the earlier lab). Tick each box; the expected result is under each step.

## 1. Server

- [ ] **Stop the old lab manager** if it still runs on this machine (`docker ps`): it holds ports 1514 and 1515, so SIEMple's manager couldn't start.
- [ ] **Settings.** In the stack's `.env` (root of the repo for `npm run stack:up`, or `/opt/siemple/.env`), set:

  ```ini
  WAZUH_API_PASSWORD=<Aa1- plus 28 random letters and digits>
  WAZUH_ENROLLMENT_PASSWORD=<Aa1- plus 28 random letters and digits>
  WAZUH_PUBLIC_ADDRESS=<the server's LAN IP, e.g. 192.168.1.20>
  ENROLL_KEY_SECRET=<base64 of 32 random bytes>
  ENROLL_DB_PASSWORD=<random letters and digits>
  ```

  Generate them as shown in [INSTALL.md](../INSTALL.md#3-create-the-settings-file), which also shows how to create the enrollment service's certificate in `enroll-tls/` (the installer does this on a Linux server). Note its SHA-256 fingerprint: `openssl x509 -in enroll-tls/cert.pem -noout -fingerprint -sha256`.

- [ ] **Start:** `docker compose up -d --build --wait`

  _Expected:_ the command returns with every service healthy; `docker compose ps wazuh-manager` shows it running.

- [ ] **Firewall:** allow TCP 1514, 1515 and 8443 inbound (Windows server, PowerShell as Administrator):

  ```powershell
  New-NetFirewallRule -DisplayName "SIEMple agents" -Direction Inbound -Protocol TCP -LocalPort 1514,1515,8443 -Action Allow -Profile Private
  ```

  On a Windows server SIEMple runs on Docker Desktop, so the enrollment service logs one warning that client IPs aren't visible (`docker compose logs enroll`). That's expected in this lab; see [Docker Desktop and client IPs](../INSTALL.md#docker-desktop-and-client-ips).

## 2. Agent PC: connectivity

- [ ] In PowerShell: `Test-NetConnection <server IP> -Port 1514` and again with `-Port 1515`.

  _Expected:_ `TcpTestSucceeded : True` for both. If not, fix this first: the server firewall, or Wi-Fi client isolation (the earlier lab failure). A wired connection or a phone hotspot without isolation works around the latter.

## 3. Agent PC: remove the old agent

- [ ] Settings → Apps → **Wazuh Agent** → Uninstall.
- [ ] In PowerShell as Administrator, confirm nothing is left:

  ```powershell
  Get-Service WazuhSvc -ErrorAction SilentlyContinue
  Test-Path 'C:\Program Files (x86)\ossec-agent'
  ```

  _Expected:_ no service printed, and `False`. If the folder is still there: `Remove-Item -Recurse -Force 'C:\Program Files (x86)\ossec-agent'`.

## 4. SIEMple: generate the command

- [ ] Sign in as an **administrator** and open **Agents**.

  _Expected:_ an empty list ("No agents yet") and an **Add agent** button.

- [ ] **Add agent** → **Windows** → **Next** → group **default**, name `lab-pc-01` → **Generate command**.

  _Expected:_ a PowerShell script with the password shown as `********`, the warning about the enrollment secret, the requirements and a `Test-NetConnection` check.

- [ ] **Reveal** shows the real password; **Hide** masks it again. **Copy**.

## 5. Agent PC: run it

- [ ] Open **Windows PowerShell as Administrator**, paste, press Enter.

  _Expected:_ after the download and install, `Wazuh agent installed and started`. No MSI is left in `%TEMP%`.

## 6. SIEMple: see it connect

- [ ] Back on the page: **I ran it, wait for the agent**.

  _Expected:_ "Waiting for agent...", then **Connected** within about a minute, showing `lab-pc-01`, the Windows version, the PC's IP and `v4.14.10`.

- [ ] **View the agent in Agents**.

  _Expected:_ the list with `lab-pc-01` highlighted, status **Active**, group `default`.

## 7. SIEMple: audit log

- [ ] **Audit Log** → category **Agents**.

  _Expected:_ "Generated an agent enroll command" by you. Its details show `os: windows`, `group: default`, `agentName: lab-pc-01`, and **no password anywhere**.

## 8. Negative checks

- [ ] **Run the same command again** on the Agent PC.

  _Expected:_ it stops with "A Wazuh agent is already installed on this computer..." and changes nothing.

- [ ] **Generate again with the name `lab-pc-01`.**

  _Expected:_ "An agent with this name is already registered..." (409); no command.

- [ ] **Sign in as a T1 or T2 analyst** and open **Agents**.

  _Expected:_ the list, but no Add agent button; opening `/agents/new` directly shows the Unauthorized page.

- [ ] _(Optional)_ **Blocked ports:** disable the firewall rule, uninstall the agent, generate a command with a new name, run it, and wait.

  _Expected:_ after two minutes the troubleshooting list appears, and the page keeps waiting. Re-enable the rule.

- [ ] _(Optional)_ **Manager down:** `docker compose stop wazuh-manager`, then reload **Agents**.

  _Expected:_ "SIEMple can't reach the Wazuh manager..."; `docker compose start wazuh-manager` brings the list back.

## 9. Backups (Linux install only)

- [ ] `sudo /opt/siemple/install.sh backup --no-logs`

  _Expected:_ a `.dump` and a `-wazuh.tar.gz` in `/opt/siemple/backups/`, and the agent reconnects by itself after the manager's short stop.

## 10. Send a link (Windows)

The Windows side of enrollment links is only checked against the Wazuh docs so far: this is its first real run. Uninstall the agent from the steps above first (section 3).

- [ ] **Agents → Add agent → Send a link** → **Windows**, group **default**, name `lab-pc-02` → **Create link**.

  _Expected:_ the link (`https://<server>:8443/e/…`), its expiry as a local time and "in 24 hours", the "shown only once" warning, and the certificate fingerprint, matching the one you noted in section 1.

- [ ] **Copy message** and paste it into Notepad on the Agent PC.

  _Expected:_ the link, the expiry, "open it on the computer you're installing the agent on", and the browser-warning note with the same fingerprint.

- [ ] On the Agent PC, open the link in Edge or Chrome.

  _Expected:_ "Your connection isn't private". In the certificate details (the "Not secure" label next to the address), the SHA-256 fingerprint matches. Continue: the page says **Install the SIEMple agent**, shows `lab-pc-02`, and picks **Windows**.

- [ ] **Download siemple-agent.ps1.** Open **PowerShell as Administrator** in the Downloads folder and run `powershell -ExecutionPolicy Bypass -File .\siemple-agent.ps1`.

  _Expected:_ it downloads and installs the MSI and ends with "Wazuh agent installed and started. It connects to <server> on port 1514." The file deletes itself. The page switches to "Script downloaded, waiting for the agent to connect", then **Connected** within about 20 seconds.

- [ ] **Check what it left behind** (PowerShell as Administrator):

  ```powershell
  Get-Service WazuhSvc
  icacls "C:\Program Files (x86)\ossec-agent\client.keys"
  Select-String -Path "C:\Program Files (x86)\ossec-agent\ossec.conf" -Pattern "<enrollment>|<address>"
  Select-String -Path "C:\Program Files (x86)\ossec-agent\ossec.log" -Pattern "Connected to the server|Requesting a key"
  ```

  _Expected:_ `WazuhSvc` is **Running** (if the service has another name, note it: the script uses `WazuhSvc`). `client.keys` lists only `BUILTIN\Administrators:(F)`. `ossec.conf` has `<enrollment><enabled>no</enabled></enrollment>` and the server's address. The log shows "Connected to the server" and **no** "Requesting a key" (it never enrolled through port 1515).

- [ ] **Agents → Pending links.** _Expected:_ `lab-pc-02` leaves the list within 15 seconds and appears in the agents table as active.

- [ ] **Open the link again**, then try **Download** again. _Expected:_ the page shows "Connected", with no download. Fetching the script URL directly gives "This link is not valid."

- [ ] **The pinned one-liner, both ways.** Uninstall the agent (section 3) and make a new link for `lab-pc-03`. On its page, open **Or paste one command into PowerShell (as Administrator)**, but before running it, change one character of the 64-character hash in the command (after `-eq '`).

  _Expected:_ `Invoke-WebRequest` fails with a trust or SSL error, and nothing is installed. The link isn't used up: the page still offers the download.

- [ ] Now copy the command unchanged and run it in PowerShell as Administrator. _Expected:_ it installs and connects like the download did, with no certificate warning.

- [ ] **Audit Log** → category **Agents**. _Expected:_ "Created an agent enrollment link", "Enrollment page opened", "Agent install script downloaded", "Agent connected through its enrollment link" for each agent; the IP is Docker's gateway address on Docker Desktop. Search the log for the link: it's in no entry.

- [ ] _(Optional)_ **Revoke and reissue.** Make a link for `lab-pc-04` and **Reissue** it before opening: _expected:_ a new link, and the old one gives "This link is not valid". **Revoke** the new one: _expected:_ the confirm dialog names `lab-pc-04`, the row goes, and the link stops working.

## 11. Agent details (Windows)

The detail page reads Wazuh's inventory of the agent. Windows parsing is tested against real Windows 11 replies; this checks the page against the PC itself. Use an agent connected in section 6 or 10, and give it a few minutes after connecting (Wazuh's first scan).

- [ ] **Agents** → click the agent's name.

  _Expected:_ the page shows its name, **Active**, the PC's IP, Windows and `v4.14.10`, with tabs Overview, Network, Software, Ports, Processes and **Windows updates**. Sign in as a T1 analyst too: the same page opens.

- [ ] **Overview.** Compare with **Task Manager → Performance** and **Settings → System → About**.

  _Expected:_ the processor name and core count match; Memory matches the installed RAM (Task Manager rounds slightly differently); Release is your Windows version (e.g. `25H2`) and Build matches `winver`. There is no Kernel row, and no `2009` anywhere.

- [ ] **Network.** Compare with `ipconfig /all`.

  _Expected:_ your Wi-Fi or Ethernet adapter with its description (e.g. "Intel(R) Wi-Fi 6E AX211"), the same MAC (Physical Address), IPv4 address and Default Gateway.

- [ ] **Software.** Search for an app you know is installed (e.g. `chrome`), then page through with the arrows.

  _Expected:_ it's found with its version; the count reads like `1-50 of 171` and the next page continues it. Typing `-chrome` shows "Search can't start with a hyphen." and the list doesn't change.

- [ ] **Ports.** Compare with `netstat -ano | findstr LISTENING` (PowerShell as Administrator).

  _Expected:_ the listening TCP ports appear with state `listening`, and most with a process name and PID.

- [ ] **Processes.** Search for `explorer`.

  _Expected:_ `explorer.exe` with its PID (as in Task Manager → Details) and memory. User and State show `—`: Windows doesn't report them to Wazuh.

- [ ] **Windows updates.** Compare with `Get-HotFix | Sort-Object HotFixID` in PowerShell.

  _Expected:_ the same KB numbers.

- [ ] **Disconnected.** Stop the agent (`Stop-Service WazuhSvc`, as Administrator), wait about a minute, and press **Refresh** on the page.

  _Expected:_ status **Disconnected**, a note that the inventory below is the last one it reported, and the tabs still show it. `Start-Service WazuhSvc` brings it back to **Active**.

## 12. Agent events (Linux and Windows)

What agents report should reach **Events** within seconds. Run this on one Linux agent and, when the lab PC is available, one Windows agent.

- [ ] **The baseline reached the agent.** On Linux: `sudo grep -c "SIEMple baseline" /var/ossec/etc/shared/agent.conf`. On Windows (PowerShell as Administrator): `Select-String "SIEMple baseline" "C:\Program Files (x86)\ossec-agent\shared\agent.conf"`.

  _Expected:_ found (2 lines on Linux). On the server, `sudo docker compose logs api | grep -i "baseline"` shows it was written once, and **Audit Log** has _Updated what agents collect and watch (SIEMple baseline)_ by **system**.

- [ ] **Failed login, Linux.** `ssh nosuchuser@localhost` on the agent, then press Enter at any prompt.

  _Expected:_ within a few seconds **Events** shows _sshd: Attempt to login using a non-existent user_ (level 5, low) for this agent, user `nosuchuser`, MITRE `T1110.001`. Opening it shows the log line from `/var/log/auth.log` (or `/var/log/secure`).

- [ ] **Brute force.** Repeat the failed login 8 times within two minutes.

  _Expected:_ also _sshd: brute force trying to get access to the system_ (level 10, medium), with the earlier lines under _Earlier log lines that led to this alert_.

- [ ] **sudo, Linux.** As a normal user, run `sudo -k true` and give a wrong password.

  _Expected:_ an event from the `sudo` or `pam` rules for that user.

- [ ] **Failed login, Windows.** Lock the screen and sign in with a wrong password, then the right one.

  _Expected:_ a Windows logon-failure event (event 4625) for this agent, from the Security log.

- [ ] **PowerShell, Windows.** Run `Get-Process | Out-Null` in PowerShell, then search **Events** for `powershell` on this agent over the last hour.

  _Expected:_ events from the _Microsoft-Windows-PowerShell/Operational_ channel appear if Wazuh's rules match them (many PowerShell events are below level 3 and are not stored; that's expected). If none ever appear, check that the agent's `ossec.log` mentions the channel.

- [ ] **Search and filters.** Search for `nosuchuser`; set Severity to _Medium and above_; click the agent's name in a row.

  _Expected:_ each narrows the list; the URL keeps the filters, so reloading shows the same list.

- [ ] **Agent tab.** Open the agent from **Agents** → **Events** tab.

  _Expected:_ only this agent's events; **Open in Events** opens the full page filtered to it.

- [ ] **Ingest keeps up after a stop.** On the server: `sudo docker compose stop ingest`, do one more failed login on the agent, wait a minute, then `sudo docker compose start ingest`.

  _Expected:_ the event appears once, shortly after the start (nothing is lost or doubled).

## 13. File integrity (Linux and Windows)

Changes to watched files should reach **File integrity** within seconds. Run this on one Linux agent and, when the lab PC is available, one Windows agent. Undo each change afterwards.

- [ ] **The watch list reached the agent.** On Linux: `sudo grep -a "Monitoring path: '/etc'" /var/ossec/logs/ossec.log | tail -1`. On Windows (PowerShell as Administrator): `Select-String "Monitoring path" "C:\Program Files (x86)\ossec-agent\ossec.log" | Select-Object -Last 15`.

  _Expected:_ Linux shows `/etc` with `whodata` among its options (not `scheduled`). Windows lists the Startup folders, `System32\Tasks` and `System32\drivers\etc`, with `whodata`. The Startup path under `C:\Users\*` should be expanded to each user's folder.

- [ ] **Persistence drill, Linux.** On the agent, as root, one after another:

  ```bash
  echo "ssh-ed25519 AAAATEST lab-drill" >> /root/.ssh/authorized_keys
  echo "labuser ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/lab-drill
  echo "* * * * * true" | crontab -
  printf '[Service]\nExecStart=/bin/true\n' > /etc/systemd/system/lab-drill.service
  ```

  _Expected:_ within seconds, **File integrity** filtered to this agent shows: `authorized_keys` **Changed** (or **Added**) with the new key as an added line; `/etc/sudoers.d/lab-drill` **Added**; the root crontab under `/var/spool/cron` **Added** (it appears after the next scan if the host had no crontabs folder yet); `lab-drill.service` **Added**. Then remove all four and check each shows **Deleted** or **Changed**.

- [ ] **A secret file.** `sudo sh -c 'echo >> /etc/shadow'`, then restore it (`sudo sed -i '$ d' /etc/shadow`).

  _Expected:_ a **Changed** row for `/etc/shadow`; the drawer shows the size and hashes changed, and says the content isn't recorded and never leaves the host. No line of the file appears anywhere.

- [ ] **Owner and permissions.** `sudo touch /etc/lab-drill.conf && sudo chmod 600 /etc/lab-drill.conf && sudo chown nobody /etc/lab-drill.conf`.

  _Expected:_ **Added**, then **Changed** rows reading "Permissions" and "Owner"; the drawer shows only the fields that changed, before → after.

- [ ] **Who did it, Linux with auditd.** On a host with auditd running (`sudo systemctl is-active auditd`; install `auditd` or `audit` if needed and restart the agent), change `/etc/hosts` as a normal user via `sudo`.

  _Expected:_ the agent's log has no `(6923)` warning; the drawer's **Who** shows the user (and the login user if different) and the process, for example `/usr/bin/tee`. Without auditd it says "Not recorded on this host"; that's expected.

- [ ] **Persistence drill, Windows.** In PowerShell as Administrator:

  ```powershell
  New-Item "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\lab-drill.txt" -Value "drill"
  Add-Content "$env:WINDIR\System32\drivers\etc\hosts" "`n# lab-drill"
  schtasks /Create /TN LabDrill /TR notepad.exe /SC ONLOGON /F
  New-ItemProperty "HKLM:\Software\Microsoft\Windows\CurrentVersion\Run" -Name LabDrill -Value "notepad.exe"
  ```

  _Expected:_ within seconds, **Added** rows for the Startup file and `System32\Tasks\LabDrill`, and a **Changed** row for `hosts` with `# lab-drill` as an added line. **Who** shows your Windows user. The Run key appears only after a scan: press **Scan now** on the agent's **Files** tab and expect the registry change within a few minutes. Undo with `Remove-Item` on the Startup file, `schtasks /Delete /TN LabDrill /F`, `Remove-ItemProperty ... -Name LabDrill`, and removing the line from `hosts`.

- [ ] **A per-user Run key, Windows.** `New-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" -Name LabDrill -Value "notepad.exe"`, then **Scan now**.

  _Expected:_ a change under `HKEY_USERS\<your SID>\...\Run`. If none appears, the `HKEY_USERS\*` wildcard isn't working on this Wazuh version: note it, since only the machine-wide keys are then watched.

- [ ] **Windows agents scan hourly.** After SIEMple has written baseline version 4 (Audit Log: _Updated what agents collect and watch_, version 4), ask the manager's API for the Windows agent's effective setting: `GET /agents/001/config/syscheck/syscheck`. Then, in PowerShell as Administrator: `Select-String "C:\Program Files (x86)\ossec-agent\ossec.log" -Pattern "\(6010\)" | Select-Object -Last 1`.

  _Expected:_ the API shows `frequency` 3600, and the agent's log shows `(6010) File integrity monitoring scan frequency: 3600 seconds`. This confirms that the shared `agent.conf` value replaces the agent's own 12 hours. A Linux agent still shows 43200. If the Windows agent shows 43200, the override doesn't work on this Wazuh version: note it in PROJECT_GUIDE section 21.

- [ ] **Noise is ignored, persistence isn't (Linux).** `sudo useradd labnoise && sudo userdel labnoise`.

  _Expected:_ **File integrity** filtered to this agent shows changes to `/etc/passwd`, `/etc/shadow`, `/etc/group` and `/etc/gshadow`, but no rows for `/etc/passwd.lock`, `/etc/shadow.lock` or the other `.lock` files, and none for `passwd-` / `shadow-`.

- [ ] **Windows Update's tasks are ignored by exact name (Windows).** Leave the agent running for a day, then on **File integrity** choose **Folder** and enter `C:\Windows\System32\Tasks\Microsoft\Windows\UpdateOrchestrator`. Then create a task in that folder: `schtasks /Create /TN "\Microsoft\Windows\UpdateOrchestrator\LabDrill" /TR notepad.exe /SC ONLOGON /F`.

  _Expected:_ no changes to the named Update tasks (`Schedule Scan`, `Schedule Work`, `USO_UxBroker` …) since baseline version 3 reached the agent, and `LabDrill` appears as **Added** within seconds. If the named tasks keep showing up, the pattern doesn't match this agent's paths (case or folder): note the path as File integrity shows it in PROJECT_GUIDE section 21. Delete `LabDrill` afterwards (`schtasks /Delete /TN "\Microsoft\Windows\UpdateOrchestrator\LabDrill" /F`).

- [ ] **Settings → File integrity.** As an administrator open **Settings → File integrity**. Under Linux add the watched path `/opt/lab-drill` and the ignored path `/etc/lab-noise`, and press **Save**. Then try the ignored path `/etc/sudo`. On the agent: `sudo mkdir -p /opt/lab-drill && echo one | sudo tee /opt/lab-drill/a.conf` and `echo x | sudo tee /etc/lab-noise`. As a Tier 1 analyst, open `/settings/file-integrity`.

  _Expected:_
  - SIEMple's own paths are listed read-only beside yours, and saving says "Saved. Agents reload their configuration within a minute or two."
  - `/etc/sudo` is refused under the field: "This would hide /etc/sudoers, which SIEMple watches because attackers use it to stay on a host".
  - The agent's log soon has `Monitoring path: '/opt/lab-drill'`. `a.conf` shows as **Added** (a change to it later comes without changed lines), and nothing appears for `/etc/lab-noise`.
  - **Audit Log** has _Changed the file integrity paths agents watch or ignore_, with the lists before and after.
  - The analyst can't open the page.

  Remove both paths and save again; that is audited too.

- [ ] **Files tab notices.** Open **Files** on a Linux agent without auditd (`systemctl is-active auditd` says inactive or unknown). Then install auditd, start it, restart the Wazuh agent and reload the tab. Open **Files** on the Windows agent too. Last, on a test Linux agent: `sudo mv /usr/bin/diff /usr/bin/diff.off`, add a comment line to `/etc/crontab`, reload the tab, and put diff back (`sudo mv /usr/bin/diff.off /usr/bin/diff`).

  _Expected:_
  - Without auditd: "Who made each change isn't recorded on this agent". Admins also see the commands to fix it; a Tier 1 analyst sees only the explanation.
  - With auditd running and the agent restarted, the notice is gone, and `GET /agents/<id>/config/syscheck/syscheck` lists `check_whodata` on `/etc`. This has only been seen in the Wazuh source so far: if the notice stays, note it in PROJECT_GUIDE section 21.
  - The Windows agent shows no notices, and its live settings list `check_whodata` on `...\System32\drivers\etc`. If it shows the whodata notice although **Who** is filled in on its changes, the Windows path matching is off: note the paths as the API lists them.
  - With diff moved away: "Config file changes arrive without the changed lines", naming `/etc/crontab`. After diff is back, the next change to `/etc/crontab` comes with its lines and the notice goes.

- [ ] **Files tab and Scan now.** Open the agent → **Files**. Search for `sshd_config` (or `hosts` on Windows). As an administrator press **Scan now**; as a Tier 1 analyst check the button isn't there.

  _Expected:_ the search narrows the list; **Show changes** opens File integrity filtered to that file. Scan now shows "Scanning…", then the last scan's new time and duration; **Audit Log** has _Started a file integrity scan on an agent_ for it. Scan now on a disconnected agent says it isn't connected.

- [ ] **Configuration assessment tab.** Open the Windows agent → **Configuration assessment**. Compare the score, passed, failed and N/A counts with the same policy in the Wazuh dashboard (Configuration assessment). Press **Failed**, then search for `password`, then open a check. Copy the link, open it in a new tab, and check the same check opens. Repeat on a Linux agent. Stop the Windows agent's service and reload the tab.

  _Expected:_ the numbers match the dashboard; the score is red below 50, amber from 50 to 79 and green from 80. The drawer shows the description, rationale, remediation (line breaks kept), what the check looked at (a registry key on Windows) and compliance tags by framework; a not-applicable check shows why. With the agent stopped, the tab still shows the last results with a "results of its last scan" note. There is no Scan now button: Wazuh has none, and the agent rescans by itself every 12 hours.

- [ ] **Filters.** On **File integrity**, set the change type to **Deleted**; switch the path box to **Folder** and enter `/etc` (or `C:\Windows\System32\drivers\etc`); enter a relative path such as `etc/hosts`.

  _Expected:_ each narrows the list and is kept in the URL; the relative path is refused with a hint and not sent.

## 14. Remove an agent

You need two test agents: one installed with **Install command** and one from a one-time link (section 10). Watch each agent's log while you remove it: `sudo tail -f /var/ossec/logs/ossec.log` on Linux, `Get-Content 'C:\Program Files (x86)\ossec-agent\ossec.log' -Wait -Tail 20` on Windows.

- [ ] **Access.** As a Tier 1 analyst open an agent: no **Danger zone**. As an admin it's at the bottom of the page.
- [ ] **Dialog.** Press **Remove agent** on the connected command-installed agent.

  _Expected:_ the red "connected and sending events now" warning; the orange note that it registers again unless uninstalled; the uninstall command for its OS. **Remove agent** stays off until the name is typed exactly.

- [ ] **Command-installed agent comes back.** Remove it _without_ uninstalling.

  _Expected:_ back on Agents with a toast, and the agent is gone. Its log shows the manager refusing the old key, then a key request to port 1515 and a new key received; within about a minute the Agents list has the same name with a **new ID**. **Audit Log** has _Removed an agent_ with the old ID, IP, OS and status. Every admin with an active account gets an email `SIEMple: agent <name> was removed` (if email is set up). Clean up: run the uninstall command from the dialog on the host, then remove the new agent.

- [ ] **Link-installed agent stays gone.** Remove the link-installed agent without uninstalling.

  _Expected:_ the dialog said it can't register again. Its log keeps reporting that the manager refused it, no new agent appears, and the link is no longer under **Pending links**. Clean up by uninstalling it.

- [ ] **History is kept.** Open **Events** and **File integrity** filtered to a removed agent's old ID.

  _Expected:_ its events and file changes from before the removal are still there.

- [ ] **Refusals.** With the manager stopped (`docker stop` the Wazuh manager), try to remove an agent, then start it again.

  _Expected:_ the dialog says SIEMple can't reach the Wazuh manager and stays open; nothing is removed or audited.

## 15. Alert queue and notifications

You need a connected Linux agent with SSH (or a Windows agent with RDP), a Telegram bot (from @BotFather) with a chat it has joined, and email set up under Settings → Email. Wazuh's brute-force rules are level 10, which SIEMple treats as **medium**, and by default only high and critical alerts are announced. So the first check is that a brute force makes one silent alert, then **Notify from** is lowered to medium to test the message.

- [ ] **Settings.** As an admin open **Settings → Alerts**. Leave the level at 10, window 15, cooldown 30 and Notify from at High. Turn on Telegram, paste the bot token and the chat id, add your address under email, and save. Press **Send test notification**.

  _Expected:_ both channels say sent; the Telegram chat and the inbox each get a test message. The token field now shows as saved and is never shown again; **Audit Log** has _Changed alert settings_ without the token, and the test. As a Tier 1 or Tier 2 analyst, **Settings → Alerts** isn't offered.

- [ ] **Brute force groups into one alert.** From another machine, fail SSH sign-in to the agent about 20 times within two minutes (`for i in $(seq 20); do ssh -o PreferredAuthentications=password -o PubkeyAuthentication=no nouser@<agent-ip> exit; done`, a wrong password each time). On Windows, fail RDP sign-in the same way.

  _Expected:_ within about 10 seconds of Wazuh's brute-force rule (5712 or 5763 for SSH, 60204 for Windows), **Alerts** shows **one** medium alert for that rule and agent, whose count grows as you repeat the attempts. No Telegram message or email. The single failures (level 5) make no alert.

- [ ] **A brute force sends one message.** Set **Notify from** to Medium and save. Resolve the alert from the last step, wait out the 30-minute cooldown (or set it to 0 for this step), then repeat the brute force, and again five minutes later.

  _Expected:_ one new medium alert, which keeps growing with the second round, and **exactly one** Telegram message and one email for it, each linking to the alert. **Audit Log** shows the Notify from change as `high` → `medium`. Put the cooldown back to 30.

- [ ] **Triage.** Open the alert. As Tier 1: Acknowledge, assign it to yourself, add a note, then Escalate.

  _Expected:_ each step shows in the drawer's history and in **Audit Log**. After escalating, Tier 1 sees no buttons on it; Tier 2 can resolve it. In two browsers at once, change the same alert in both: the second gets "Someone else changed this alert" and shows the first change.

- [ ] **Cooldown and reopen.** Resolve the alert, then brute-force again within 30 minutes.

  _Expected:_ a new alert opens (the old one stays resolved), with no second message, because of the cooldown.

- [ ] **Telegram down.** Change the chat id to one the bot isn't in, save, and repeat the brute force after the cooldown.

  _Expected:_ the alert still appears at once. The API log has "Alert notification not delivered" with the alert id and channel, never the token; it gives up after about 20 minutes.

## 16. Detection rules

You need a connected Linux agent with SSH and a real account on it, and a Tier 1, a Tier 2 and an admin account in SIEMple. Rule alerts are high, so they are announced on the channels that are on; turn those off in **Settings → Alerts** first if nobody should get messages.

- [ ] **Slow SSH guessing.** From another machine, enter one wrong password for the real account every two minutes, five times: `ssh -o NumberOfPasswordPrompts=1 -o PubkeyAuthentication=no <user>@<agent-ip>`.

  _Expected:_ within about 15 seconds of the fifth try, **Alerts** has one high alert, _SSH password guessing_, matched on the other machine's address, with five linked events. Ten means the agent reads the same lines from two logs: check that baseline version 5 reached it, and that nobody added `auth.log` or `secure` to its configuration by hand. Wazuh's own brute-force rules (5712, 5763) don't fire at this speed. With a made-up user name it takes three tries, because each one is logged twice.

- [ ] **New user.** On the agent: `sudo useradd demo1`, then `sudo userdel demo1`.

  _Expected:_ one high alert, _User account created or enabled_, matched on the agent's ID.

- [ ] **SIEMple login guessing.** On the SIEMple sign-in page, use an email that has no account and enter a wrong password five times within five minutes.

  _Expected:_ 10 to 20 seconds later there is one high alert, _SIEMple login guessing_, matched on your address, that says how many audit log entries were counted. The admin also gets **Open the audit log for that time**, which shows the five failures. Tier 1 and Tier 2 see only the count. On Docker Desktop the address is Docker's gateway.

- [ ] **Make a rule.** As Tier 2, open **Detection rules → New rule**: _Wazuh rule is 5402_, every match, grouped by agent, one MITRE technique. Read the sentence at the end, create the rule and turn it on. Then run `sudo ls` on the agent.

  _Expected:_ the rule is off until you turn it on, and raises an alert within about 15 seconds. As Tier 1, the page shows the rule without **New rule**, switches or buttons.

- [ ] **Turn a hunt into a rule.** As Tier 2, open **Threat hunting**, search for _Rule groups include syscheck_ with the text `checksum`, then choose **Save as rule**.

  _Expected:_ the rule form opens with that condition, every match, grouped by agent, and turned off. It warns that rules can't search text. **Test on last 7 days** finds the file changes. As Tier 1, there is no **Save as rule**.

- [ ] **Save and share a hunt.** As Tier 1, search for something, then choose **Save hunt** twice: once as it is, once under another name with **Share with the team** on. Sign in as Tier 2 and open **Threat hunting → Saved hunts → Team**.

  _Expected:_ Tier 2 sees only the shared hunt, and opening it runs the same search. **Stop sharing** takes it off the list; Tier 1 still has both under **Mine**. The audit log shows both saves and the change.

- [ ] **Two people, one rule.** Open the rule's form in two browsers. Save a new severity in the first, then a new description in the second.

  _Expected:_ the second is told who changed the rule and what, keeps its text, and can't save until it loads the newer version. Do it again, but turn the rule off and on in the first: the second is told the settings are the same as before.

- [ ] **Built-in rule.** Edit _SSH password guessing_.

  _Expected:_ only the count, the window and the severity can be changed; the rest is shown with the reason. There is no **Archive**.

- [ ] **Archive.** Archive your own rule, then open its alert and click the rule's name.

  _Expected:_ the dialog says it can't be undone. The alert is still open, and its link shows the rule as archived, with no buttons. **Audit Log** has every change to the rule.

## When you're done

To uninstall the lab agents again: Settings → Apps → **Wazuh Agent** → Uninstall. Revoke any links still under **Pending links**.
