# Installing SIEMple

SIEMple runs as a set of Docker containers on one Linux server. A single command installs it, and the same script handles updates, backups and restores afterwards.

To use a Windows, Mac or Linux PC as the server instead, built from the source code (this also works before any release is published), see [Running on your own PC](#running-on-your-own-pc-windows-mac-or-linux).

- [Requirements](#requirements)
- [Install](#install)
- [Running on your own PC](#running-on-your-own-pc-windows-mac-or-linux)
- [First-time setup](#first-time-setup)
- [Adding agents](#adding-agents)
  - [Sending an enrollment link](#sending-an-enrollment-link)
- [Agent events](#agent-events)
- [File integrity](#file-integrity)
- [Email](#email)
- [SIEMple health (Grafana)](#siemple-health-grafana)
- [Monitoring and alerts](#monitoring-and-alerts)
- [HTTPS](#https)
- [Everyday tasks](#everyday-tasks)
- [Updating](#updating)
- [Backups and restore](#backups-and-restore)
- [Settings](#settings)
- [Installing without the script](#installing-without-the-script)
- [Uninstalling](#uninstalling)
- [Troubleshooting](#troubleshooting)
- [Security notes](#security-notes)

## Requirements

| What    | Minimum                                                                                                                                                                 |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server  | Linux, x86-64 or ARM64 (for example a Raspberry Pi 4/5 or an ARM cloud server)                                                                                          |
| Memory  | 2 GB RAM; 4 GB recommended (the Wazuh manager uses about 300 MB idle, more as agents report)                                                                            |
| Disk    | 5 GB free, plus room for the database and SIEMple's own logs to grow (logs are kept 14 days by default)                                                                 |
| Docker  | [Docker Engine](https://docs.docker.com/engine/install/) **26.0 or newer** (`docker version`) with the Compose plugin **2.30 or newer** (`docker compose version`)      |
| Socket  | The Docker socket at `/var/run/docker.sock`, read through a read-only proxy for the health logs (`DOCKER_SOCKET` for rootless Docker)                                   |
| Network | One free port for the web interface (80 by default); ports 80 and 443 for HTTPS; TCP 1514 and 1515 for agents; TCP 8443 for enrollment links                            |
| openssl | Used by the installer to create the enrollment service's certificate. Preinstalled on most distributions (`apt-get install openssl` or `dnf install openssl` otherwise) |

Docker isn't installed for you. On most distributions `curl -fsSL https://get.docker.com | sh` installs both Docker and the Compose plugin. Docker Desktop (Windows with WSL 2, or Mac) works too, but it hides client IP addresses from SIEMple (see [Docker Desktop and client IPs](#docker-desktop-and-client-ips)): for a real deployment, use Linux with Docker Engine.

## Install

```bash
curl -fsSL https://github.com/AjayKrishna9633/Siem-development/releases/latest/download/install.sh | sudo bash
```

That address serves the installer of GitHub's latest _stable_ release. While every release is still a release candidate (a "pre-release"), the newest installer is on its own release page instead, so download that one: `https://github.com/AjayKrishna9633/Siem-development/releases/download/vX.Y.Z-rc.N/install.sh`, with the version from the [releases page](https://github.com/AjayKrishna9633/Siem-development/releases). The installer then installs the newest release, whichever it is.

To read the script before running it:

```bash
curl -fsSLO https://github.com/AjayKrishna9633/Siem-development/releases/latest/download/install.sh
less install.sh
sudo bash install.sh
```

The installer:

1. checks that Docker and Compose are present and recent enough;
2. downloads the release's `docker-compose.yml` and settings template into `/opt/siemple`;
3. creates `/opt/siemple/.env` with newly generated passwords and secrets (readable by root only), including the agent enrollment password and `SETTINGS_ENCRYPTION_KEY` (which protects the email password you save in SIEMple), and sets `WAZUH_PUBLIC_ADDRESS` to this server's IP;
4. downloads the images and starts the containers, waiting until every one reports healthy;
5. prints the address to open, where to find the SIEMple Health dashboard (Grafana), the address agents connect to, and a **setup token**.

Options go after `bash -s --` when piping, or after `install.sh` when running a downloaded copy:

```bash
curl -fsSL .../install.sh | sudo bash -s -- --port 8080
```

| Option               | Effect                                                                                        |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `--port N`           | Serve on port N instead of 80                                                                 |
| `--url URL`          | The address people will use, if it isn't `http://<server IP>` (for example `http://siem.lan`) |
| `--domain NAME`      | Serve HTTPS at NAME with a free Let's Encrypt certificate (see [HTTPS](#https))               |
| `--version X`        | Install release X (for example `1.2.0`) instead of the newest one                             |
| `--stable`           | When choosing the newest release, leave out release candidates (pre-releases)                 |
| `--smtp-host H`      | Send email through mail server H (optional: email can also be set up later in the web UI)     |
| `--smtp-port N`      | The mail server's port (587 by default)                                                       |
| `--smtp-user U`      | The mail account; you're asked for its password (see [Email](#email))                         |
| `--smtp-from A`      | The sender, for example `"SIEMple <siem@example.com>"` (the account address by default)       |
| `--monitoring`       | Turn on uptime checks and alerts (see [Monitoring and alerts](#monitoring-and-alerts))        |
| `--alert-email A`    | Email alerts to A (commas between addresses); needs the `--smtp-*` options or `SMTP_*`        |
| `--telegram-chat ID` | Post alerts to this Telegram chat; you're asked for the bot token                             |
| `--hc-url URL`       | Dead man's switch: a [healthchecks.io](https://healthchecks.io) ping URL                      |

To install somewhere other than `/opt/siemple`, set `SIEMPLE_DIR`, for example `curl ... | SIEMPLE_DIR=$HOME/siemple bash` (without `sudo`, your user must be in the `docker` group).

Running the installer again is safe: it keeps the existing `.env`, so passwords and data are untouched.

## First-time setup

1. Open the address the installer printed.
2. Enter the setup token. It proves you have access to the server, so only the person who installed SIEMple can create the first administrator.
3. Fill in the organization name, the address people will use to reach SIEMple (it goes into invitation and password-reset links), and the first administrator's account.

The token is valid for 24 hours. Until setup is complete, a new token is issued every time SIEMple starts, and any earlier one stops working. To get a fresh token at any time:

```bash
sudo /opt/siemple/install.sh token
```

## Adding agents

An agent is the Wazuh agent installed on a machine you want to protect. Only administrators can add agents; everyone can see the list under **Agents**. **Agents → Add agent** offers two ways:

- **Copy install command:** you run one command on the machine yourself, and SIEMple shows the agent once it connects.
- **Send a link:** SIEMple registers the agent straight away and gives you a one-time link. Whoever installs it opens the link **on that machine**, downloads a script and runs it. No password travels with it, and the link works once. See [Sending an enrollment link](#sending-an-enrollment-link).

### Before you start

- **The address agents use.** `WAZUH_PUBLIC_ADDRESS` in `/opt/siemple/.env` is the IP or name the agent machines use to reach this server. The installer sets it to the server's IP; change it if agents reach the server another way (a DNS name, a NAT address), then run `cd /opt/siemple && sudo docker compose up -d`. Until it's set, Add agent says so.
- **Ports open on the server.** Agents send events on TCP **1514**. The install command also enrolls on **1515**; enrollment links are opened on **8443**. With `ufw`: `sudo ufw allow 1514/tcp && sudo ufw allow 1515/tcp && sudo ufw allow 8443/tcp`. In the cloud, allow them in the security group too.
- **The agent machine can reach them.** Guest and office Wi-Fi often isolates clients from each other, which blocks this even when the firewall is open. The page shows a check to run first: `Test-NetConnection <address> -Port 1515` on Windows, `nc -zv <address> 1515` on Linux.
- **On the agent machine:** administrator rights (Windows) or `sudo` (Linux), internet access to `packages.wazuh.com`, and **no Wazuh agent installed already** (see below). Linux needs `curl` and systemd. Supported: 64-bit Windows; Debian/Ubuntu (DEB) and RHEL, Rocky, Alma or Fedora (RPM), on x86_64 or arm64.

### Copying an install command

1. Open **Agents** and choose **Add agent**.
2. Pick the operating system, and for Linux the architecture (`uname -m` prints `x86_64` or `aarch64`).
3. Pick a group (the agent gets that group's configuration in Wazuh) and, optionally, a name. Without a name the agent uses the machine's name. Names use letters, digits, dots, hyphens and underscores, up to 64 characters.
4. Choose **Generate command**. The command is masked; **Copy** copies the real one, and **Reveal** shows it.
5. Run it on the machine: in **Windows PowerShell opened as Administrator**, or in a Linux terminal (it asks for your `sudo` password).
6. Choose **I ran it, wait for the agent**. The page shows **Connected** with the agent's name, OS, IP and version once it's up, usually within a minute.

The command downloads the agent package from `packages.wazuh.com`, installs it with this server's address, the group, the name and the enrollment password, starts the agent service and deletes the downloaded file. It installs the same Wazuh version as SIEMple's manager, never a newer one. It stops without changing anything if a Wazuh agent is already installed.

**The command contains the enrollment password.** Anyone who has it can add agents to this SIEMple, so don't paste it into chats, tickets or shared documents. SIEMple records each generated command in the audit log (who, when, OS, group and name; never the password). To change the password, set a new `WAZUH_ENROLLMENT_PASSWORD` in `.env` (20 or more letters, digits and `- _ . : @ + = ! # ,`) and run `sudo docker compose up -d`; agents that already enrolled keep working, and older commands stop working.

### Removing an old agent first

A machine that already has a Wazuh agent (for example one that reported to another server) keeps its old settings even when you install over it, so the command refuses to run. Remove it first:

- **Windows:** Settings → Apps → **Wazuh Agent** → Uninstall. If `C:\Program Files (x86)\ossec-agent` is still there afterwards, delete it.
- **Debian or Ubuntu:** `sudo apt-get purge wazuh-agent`, then `sudo rm -rf /var/ossec` if the folder is still there.
- **RHEL, Rocky, Alma or Fedora:** `sudo dnf remove wazuh-agent` (or `yum`), then `sudo rm -rf /var/ossec` if the folder is still there.

### If the agent doesn't connect

After two minutes the page lists the usual causes, and keeps waiting:

- **Ports blocked:** run the connectivity check from the agent machine. Both ports must answer. If they don't, check the server's firewall, the cloud security group, and Wi-Fi client isolation.
- **Not run as administrator:** on Windows the command must run in PowerShell opened with _Run as administrator_; on Linux with `sudo`.
- **An old agent is installed:** the command printed "A Wazuh agent is already installed". Remove it (above) and run the command again.
- **Wrong address:** the command connects to `WAZUH_PUBLIC_ADDRESS`. If the machine reaches the server by another IP or name, fix the setting and generate a new command.
- **"An agent with this name is already registered":** another agent uses that name and is connected, or enrolled less than an hour ago. Pick another name, or remove the old agent in Wazuh.
- **"SIEMple can't reach the Wazuh manager":** check `sudo docker compose ps wazuh-manager` and `sudo docker compose logs --tail 50 wazuh-manager api`. The manager takes about 20 seconds to start.

### Sending an enrollment link

Use this when someone else installs the agent: a colleague at a branch office, or the person whose laptop it is. SIEMple registers the agent in Wazuh when you make the link, so the machine never needs the enrollment password. It only needs port **1514**, not 1515.

**Making the link**

1. **Agents → Add agent → Send a link.**
2. Pick the operating system (and the architecture for Linux), the group, and a **name**. The name is required: Wazuh issues the agent's key for that name.
3. Choose **Create link**. SIEMple shows the link **once**, with its expiry (24 hours) as a local time and a relative time. **Copy** copies the link; **Copy message** copies a short text to send: the link, the expiry, and "open it on the computer you're installing the agent on".

The link is a secret. It works for **one** install, and the person who has it can install that one agent. Send it only to whoever installs it.

**What the person installing sees**

1. They open the link **on the machine they're installing on**. Their browser first warns that the connection isn't private (see [The browser warning](#the-browser-warning)).
2. The page picks their operating system (they can switch) and offers **one download**: `siemple-agent.ps1` on Windows, `siemple-agent.sh` on Linux, with the steps to run it:
   - **Windows:** open PowerShell as Administrator, go to the folder with the file, then run `powershell -ExecutionPolicy Bypass -File .\siemple-agent.ps1`.
   - **Linux:** in a terminal in that folder, run `sudo bash siemple-agent.sh`.

   There's also a one-line command to paste instead of downloading. It checks SIEMple's certificate itself, so it shows no warning.

3. The script installs the agent with this server's address, gives it its key, starts it, and deletes itself. The page changes to "Script downloaded, waiting for the agent to connect", then to **Connected** (it checks every 5 seconds).

The script can be downloaded **once**. If it's lost, the page says to ask for a new link. A link that expired or was revoked shows "This link has expired or was revoked. Ask your admin for a new one."

**Pending links**

**Agents** lists the links still waiting for an install under **Pending links** (administrators only): name, group, OS, when it expires, whether the script was downloaded, and the status. It refreshes every 15 seconds.

- **Revoke** (it asks first) stops the link and removes the agent from Wazuh, so even a script that was already downloaded can't connect.
- **Reissue** gives a new link, shown once like a new one. If the script wasn't downloaded yet, the same agent just gets a new link. If it was (or the link expired), the old agent is removed from Wazuh and a new one is registered with the same details.
- Links nobody used are removed from Wazuh and marked expired once their 24 hours are up.

Every step is in the audit log: link created, revoked, reissued, connected and expired, and on the installing side each page opened, script downloaded and refused request (unknown or expired link, script already downloaded, too many requests), with the client's IP. The link itself is never recorded.

#### The browser warning

The enrollment page runs on its own port (8443) with its **own certificate**, which the installer creates. No public authority vouches for it, so browsers warn that the connection isn't private. That's expected. The person can check they reached the right server before continuing: SIEMple shows the certificate's **SHA-256 fingerprint** with every new link, and **Copy message** includes it. In the browser, the certificate details (the padlock or "Not secure" next to the address) show the same fingerprint.

The one-line command on the page needs no such check: it only connects if the server presents exactly this certificate's key, and refuses anything else.

To see the fingerprint and the expiry date, or to make a new certificate (for example after changing `WAZUH_PUBLIC_ADDRESS`, or before it expires after 825 days):

```bash
sudo /opt/siemple/install.sh enroll-cert           # show it
sudo /opt/siemple/install.sh enroll-cert --renew   # make a new one
```

After `--renew`, links already sent keep working, but a one-line command someone copied before the change won't: its built-in check is for the old certificate. The page always shows a current command.

#### Docker Desktop and client IPs

On **Linux with Docker Engine**, the enrollment service sees each client's real IP address. That's what its per-IP limits and the audit log rely on. **Docker Desktop** (Windows, Mac) forwards published ports through its own gateway, so every request seems to come from the same address. Then:

- the audit log shows Docker's gateway address instead of the real client's;
- the per-IP limits are shared by **all** clients together, so several people installing at once can run into them.

The service logs one warning when it notices this ("client IPs aren't visible"). For real deployments, use Linux with Docker Engine. For a lab or a small office on Docker Desktop, raise the limits in `.env` and run `docker compose up -d`:

| Setting                    | Default | Counts                                           |
| -------------------------- | ------- | ------------------------------------------------ |
| `ENROLL_RATE_LIMIT_STATUS` | 30      | Status checks per minute (an open page makes 12) |
| `ENROLL_RATE_LIMIT_PAGE`   | 120     | Page and asset requests per 5 minutes            |
| `ENROLL_RATE_LIMIT_SCRIPT` | 10      | Script downloads per 15 minutes                  |

#### If a link doesn't work

- **The page doesn't open at all:** port 8443 is blocked between the machine and the server. Check the firewall and the cloud security group, and `sudo docker compose ps enroll`.
- **"This link is not valid":** the link was mistyped, has expired (24 hours), was revoked, or was replaced by a reissue. Make a new one or reissue it from **Pending links**.
- **"Too many requests":** the address hit a limit. Wait a few minutes; on Docker Desktop see above.
- **The one-line command fails with `public key does not match pinned public key`:** the certificate was renewed after it was copied. Copy the command from the page again.
- **"This link cannot be used right now":** the server side is misconfigured (usually `WAZUH_PUBLIC_ADDRESS` unset, or `ENROLL_KEY_SECRET` changed). The link isn't used up; fix the setting and the same link works. `sudo docker compose logs --tail 50 enroll` says which.
- **The script ran but the agent doesn't connect:** see [If the agent doesn't connect](#if-the-agent-doesnt-connect); only port 1514 matters here.

## Agent events

Once agents are connected, **Events** (in the top bar, for every role) lists what they've reported: logins and failed logins, sudo, SSH brute force, user and group changes, file changes, package installs, configuration-check results and the like, newest first. Filter by time, severity, agent or type, search for a user name, IP address or any text from the log line, and open an event for every detail, including the original log line and the raw Wazuh alert. Each agent's page has the same list on its **Events** tab.

Severity comes from the Wazuh rule's level: 0–6 **low**, 7–11 **medium**, 12–14 **high**, 15 **critical**.

**How they get there.** The Wazuh manager checks everything agents send against its rules and writes the matches (level 3 and up) to a file; SIEMple's `ingest` service reads that file and stores each alert in the database, usually within a second. Nothing is lost when SIEMple or the database stops: the ingest service carries on from where it stopped, as long as the manager still has the files.

### What agents collect

SIEMple keeps a baseline in the configuration Wazuh shares with every agent in the `default` group, so even a minimal host reports its logins:

- **Linux:** `/var/log/auth.log`, `/var/log/secure`, `/var/log/syslog`, `/var/log/messages`, `/var/log/dpkg.log` and the auditd log (whichever the host has).
- **Windows:** PowerShell, Windows Defender and (if installed) Sysmon event logs, on top of the Application, Security and System logs the agent reads anyway.

Agents pick it up by themselves within a minute; no reinstall. SIEMple checks it every hour and puts it back if it's removed.

**Adding your own:** the configuration lives in Wazuh at `/var/ossec/etc/shared/default/agent.conf` inside the `wazuh-manager` container. SIEMple only manages the part between the `SIEMple baseline: start` and `SIEMple baseline: end` comments; add your own `<agent_config>` blocks above or below it and they're left alone. For example, to collect a web server's access log:

```bash
cd /opt/siemple
sudo docker compose exec wazuh-manager vi /var/ossec/etc/shared/default/agent.conf
```

```xml
<agent_config name="web-*">
  <localfile>
    <log_format>apache</log_format>
    <location>/var/log/nginx/access.log</location>
  </localfile>
</agent_config>
```

**Harmless message on agents:** a Linux agent logs `(1103): Could not open file '/var/log/secure'` (or `messages`, or the audit log) once when it starts, for each file in the baseline that its distribution doesn't have. It changes nothing.

### Keeping events, and disk space

Events are kept for **90 days** (`EVENTS_RETENTION_DAYS` in `.env`; then `sudo docker compose up -d`). Once an hour SIEMple deletes each day that has passed that age, all at once.

Plan on about **2 KB of disk per event**. A quiet server sends a few hundred events a day; package updates and configuration scans arrive in bursts of hundreds. As a guide, 1 million events take about 2 GB, and searching 30 days of them still answers in a few hundredths of a second. The ingest service stores about 2,000 events a second, far more than agents produce.

### Checking it works

On a Linux agent, try to log in over SSH as a user that doesn't exist (`ssh nosuchuser@localhost`). Within a few seconds **Events** shows _sshd: Attempt to login using a non-existent user_ for that agent. If nothing arrives:

- `sudo docker compose ps ingest` should say `healthy`, and `sudo docker compose logs --tail 20 ingest` should show an `Ingest status` line every minute.
- On the agent, `/var/ossec/logs/ossec.log` should show `Analyzing file: '/var/log/auth.log'` (or `/var/log/secure`). If it doesn't, the agent isn't in the `default` group, or hasn't reloaded yet.

## File integrity

**File integrity** (in the top bar, for every role) lists files that were added, changed or deleted on your agents, newest first. Filter by time, agent, change type, one file or a whole folder, and open a change to see:

- **before → after** for each detail that changed (size, permissions, owner, group, modification time, hashes);
- **the changed lines**, for the config files where SIEMple keeps them;
- **who** made the change, where the host can record it;
- the Wazuh rule, and every other change to the same file.

Each agent's page has a **Files** tab with every file Wazuh tracks on it and when it last scanned. Administrators can press **Scan now** to check the agent's files at once instead of waiting for the next scan.

### What agents watch

The same SIEMple baseline as [What agents collect](#what-agents-collect) also tells agents which files to watch. Changes in these are reported **within seconds**:

- **Linux:** everything in `/etc`, user crontabs, and the `.ssh` folders of root and every user in `/home`.
- **Windows:** the Startup folders (all users and each user), Scheduled Tasks, and the `hosts` file. The registry's Run and RunOnce keys, Winlogon and Windows Defender exclusions are checked at each scan (Wazuh can't watch the registry live).

The agent's own default list (`/usr/bin`, `/usr/sbin`, `/bin`, `/sbin`, `/boot` on Linux, system folders on Windows) is still checked too, at each scan: every 12 hours, or when you press Scan now.

**Changed lines** are kept only for config files where they matter: `sshd_config`, `sudoers`, `passwd`, `group`, `hosts`, cron, PAM, systemd units in `/etc/systemd/system`, the shell profile scripts, `ld.so.preload`, `rc.local`, user crontabs and `authorized_keys` (so you can see which SSH key was added). **They're never kept for secrets:** `/etc/shadow`, SSH host keys, private keys (`.ssh/id_*`) and `/etc/ssl/private`. Changes to those still show up with their hashes, but their content never leaves the host.

**Who did it:**

- **Windows** records it itself.
- **Linux** needs `auditd` running on the host. SIEMple doesn't install anything on your hosts. Without auditd, changes are still seen within seconds but show "Not recorded on this host", and the agent logs two harmless warnings, `(6923)` and `(6913)`. To get the user and process on a Linux host, install auditd there (`apt install auditd` or `dnf install audit`) and restart the agent.

**No changed lines on a Linux host?** The agent needs the `diff` program. Some minimal images don't have it, and then the agent's log shows `(6714) Command diff output an error`. Install `diffutils` on that host. The next change after that comes with its lines.

**Adding your own paths** works like adding log files: put a `<syscheck>` block in your own `<agent_config>` outside SIEMple's markers. Where your entry and SIEMple's list the same path, the most specific entry's options apply.

### What to expect

- **Bursts:** an agent sends at most 50 file changes a second by default, so a package upgrade that touches thousands of files reaches SIEMple over a few minutes. A scan finishes only when its changes are sent: 10,000 new files took about 3½ minutes.
- **New folders:** a new user's `.ssh` folder (or a folder that didn't exist when the agent started) is watched from the next scan. Press Scan now to start at once.
- **Disk space:** file changes are events like any other, about 2 KB each, kept for the same 90 days. The File integrity page stays fast with hundreds of thousands of them: every filter answered in a few hundredths of a second with 200,000 changes.

### Checking it works

On a Linux agent, run `sudo sh -c 'echo "# test" >> /etc/hosts'`:

1. Within a few seconds **File integrity** shows a **Changed** row for `/etc/hosts` on that agent.
2. Open it: the size and hashes changed, and the content shows the added line `# test`.
3. Remove the line again afterwards.

If nothing arrives, first check [Agent events](#checking-it-works) (file changes travel the same way). Then, on the agent, `/var/ossec/logs/ossec.log` should show `Monitoring path: '/etc'` with `whodata` or `realtime` among its options. If it shows `scheduled`, the agent hasn't picked up SIEMple's baseline yet.

## Email

SIEMple emails invitations, password-reset links and security notices. Without email it still works: administrators get each link on screen to copy and send themselves.

### Set it up in SIEMple (recommended)

1. Sign in as an administrator and open **Settings → Email**.
2. Pick a provider (**Gmail**, **Microsoft 365** or **Custom**). The preset fills in the server, port and security; for Custom, enter your mail server's details.
3. Enter the account's username and password, and the sender name and address, then **Save**. It takes effect straight away; there's nothing to restart.
4. **Send test email**, to yourself or another address. A failure names the likely cause (see the table below).

The password is stored encrypted with `SETTINGS_ENCRYPTION_KEY` from `.env` and is never shown again: the page only says that one is saved, and **Change** replaces it. Every change is recorded in the audit log (which fields changed, never their values), and so is every test email. **Disable email** turns it off and deletes the saved password.

If the page says **Encryption key not configured**, `.env` has no `SETTINGS_ENCRYPTION_KEY` (an install from before email settings existed that hasn't been updated yet). `sudo /opt/siemple/install.sh update` adds one, or add `SETTINGS_ENCRYPTION_KEY=` with the output of `openssl rand -base64 32` and run `cd /opt/siemple && sudo docker compose up -d`.

### Set it up in .env (automated installs)

Pass the mail server to the installer:

```bash
curl -fsSL .../install.sh | sudo bash -s -- --smtp-host smtp.example.com --smtp-user siem@example.com --smtp-from "SIEMple <siem@example.com>"
```

It asks for the password without showing it. There is deliberately no option for the password itself, because options are visible to anyone on the server (`ps`) and stay in your shell history. For a script without a terminal, put the password in `SIEMPLE_SMTP_PASSWORD` and keep it in the environment rather than on the command line, for example `sudo --preserve-env=SIEMPLE_SMTP_PASSWORD bash install.sh --smtp-host ...` with the variable exported from a file only root can read.

The installer writes `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM` to `.env`; you can also edit them there yourself and run `sudo docker compose up -d`. While `SMTP_HOST` is set, **Settings → Email** shows these settings read-only ("Managed by the server's .env") and can still send a test email. Remove `SMTP_HOST` to manage email in the web UI instead.

### Gmail

Gmail doesn't accept your normal password here; it needs an **App Password**:

1. Turn on 2-Step Verification for the Google account.
2. Open [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords), create an App Password named "SIEMple", and copy the 16 characters it shows.
3. In **Settings → Email**, choose **Gmail**, enter the full Gmail address as the username, paste the App Password, and use the same address as the sender.

Google Workspace accounts may need an administrator to allow App Passwords.

### Ports

| Port | Security | Used by                                                                |
| ---- | -------- | ---------------------------------------------------------------------- |
| 587  | STARTTLS | Most providers, including Gmail and Microsoft 365                      |
| 465  | TLS      | Providers that use implicit TLS                                        |
| 25   | None     | Only a relay on your own trusted network; often blocked by cloud hosts |

The server must be allowed to make outgoing connections to that port.

### When the test email fails

| What you see                                 | Likely cause                                                           | What to do                                                                                                                       |
| -------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Rejected the username or password (SMTP 535) | Wrong password; Gmail without an App Password; SMTP login turned off   | Re-enter the password. For Gmail use an App Password; for Microsoft 365 an administrator must allow "Authenticated SMTP"         |
| Didn't answer in time                        | The port is blocked, or the host is wrong                              | Check the host, and that the firewall and the hosting provider allow outgoing connections on that port                           |
| Refused the connection                       | Wrong port, or the server doesn't take mail there                      | Check the port: 587 for STARTTLS, 465 for TLS                                                                                    |
| The encrypted connection failed              | Security setting and port don't match                                  | TLS goes with 465, STARTTLS with 587                                                                                             |
| Refused the From address (SMTP 550 or 553)   | The account may not send as that address                               | Use the account's own address, or an alias the provider has verified                                                             |
| Host name could not be found                 | A typo in the host, or DNS                                             | Check the spelling                                                                                                               |
| Email stopped after moving to a new server   | `SETTINGS_ENCRYPTION_KEY` changed, so the saved password can't be read | Enter the password again in Settings → Email, or restore with the backup's `-settings.key` (see [Backups](#backups-and-restore)) |

## SIEMple health (Grafana)

SIEMple collects the logs of its own containers (api, web, postgres, redis, loki, grafana, alloy and the Docker API proxy) with [Alloy](https://grafana.com/oss/alloy/), keeps them in [Loki](https://grafana.com/oss/loki/) and shows them in [Grafana](https://grafana.com/oss/grafana/), which comes with the install at:

```
<your SIEMple address>/grafana/
```

This answers one question: **is SIEMple itself healthy?** It holds no security events: those come from Wazuh agents through SIEMple's own pipeline, and nothing else can send logs in. There is no ingest API, syslog receiver or remote agent, and Loki and Alloy publish no ports.

Grafana has its own sign-in, separate from SIEMple's. The user is `admin` and the password was generated during the install:

```bash
sudo grep GRAFANA_ADMIN_PASSWORD /opt/siemple/.env
```

Grafana's first start sets up its own database and can take a few minutes on a slow disk. The installer doesn't wait for it: if Grafana is still starting when everything else is up, it says so and finishes the install. Check it later with `sudo /opt/siemple/install.sh status`.

The password is only used on Grafana's very first start. After that the password lives in Grafana: change it there (your avatar → Profile → Change password), and editing `.env` has no effect. Forgot it? Set a new one with:

```bash
cd /opt/siemple && sudo docker compose exec grafana grafana cli admin reset-admin-password '<new password>'
```

What's there:

- **Dashboards → SIEMple → SIEMple Health**: API request rate, 5xx error rate, p95 latency by route, log volume by service and the most recent errors.
- **Drilldown → Logs**: point-and-click exploring, no query language needed.
- **Explore**: write [LogQL](https://grafana.com/docs/loki/latest/query/) queries, for example `{service="api", level="error"}` or `{service="api"} | json | route="/api/users" | status >= 500`.

Every line has four labels: `project` (this install's compose project, `siemple` unless you changed it), `service` (the container: `api`, `web`, `postgres`, …), `level` (`info`, `warn`, `error`, `fatal`) and `env`. `{project="siemple"}` shows everything; `{service="api"}` shows the API's request lines. The API's request lines are JSON with `requestId`, `method`, `route` (the route template, like `/api/users/:id`), `status` and `durationMs`. Request bodies, passwords, tokens, cookies, `Authorization` headers and the setup token never reach the logs, and health checks are left out.

The SIEMple dashboard can't be edited in place (an update would overwrite it); use **Save as** to make your own copy. Logs are deleted after 14 days; change that with `LOKI_RETENTION` (see [Settings](#settings)).

Grafana, Loki and Alloy don't contact the internet: usage reporting, update checks and plugin downloads are switched off, so they work on networks without internet access.

**How Alloy reads the logs.** Alloy asks Docker for the logs through the Docker API, so it works wherever Docker keeps its files, Docker Desktop included. It only lists containers labelled with this install's compose project, so nothing from other containers on the server is read.

Alloy never touches the Docker socket itself. A small proxy ([docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy)) holds the socket, mounted read-only, and answers only read requests for containers and networks: anything that would change Docker (create, start, stop, exec, delete) is refused. The proxy sits on a private network that only Alloy can reach, and publishes no port. One thing worth knowing: reading containers includes their settings, environment variables among them, so a compromised Alloy could read SIEMple's secrets, but it couldn't take over Docker or the server. Giving Alloy the socket directly, even read-only, would allow exactly that.

## Monitoring and alerts

The health logs above show what happened; monitoring tells you **when something breaks**. It is optional and off by default, because it adds about 150-200 MB of RAM and its alerts need somewhere to go. With it on:

- [Prometheus](https://prometheus.io) checks every SIEMple service every 15 seconds through the [blackbox exporter](https://github.com/prometheus/blackbox_exporter): the API's health check (which also fails when Postgres or Redis is down), the website, the enrollment service, the Wazuh manager's ports 1514 and 55000, Postgres and Redis. It also reads the server's CPU, memory and disk through [node-exporter](https://github.com/prometheus/node_exporter).
- Grafana evaluates the alert rules and sends the alerts.
- A small heartbeat container pings [healthchecks.io](https://healthchecks.io) every minute while Grafana and Prometheus are healthy, so you also hear about it when the whole server, Docker or the alerting itself goes down (a dead man's switch).
- **Dashboards → SIEMple → SIEMple Uptime** shows each service's status and history, uptime in the selected range, response times and the host gauges.

Prometheus publishes no port, its data isn't backed up (losing it only loses history; it is kept 15 days, `PROMETHEUS_RETENTION`). Only the heartbeat contacts the internet, and only when `HC_PING_URL` is set.

### Turning it on

When installing, or later on an existing install (the installer keeps `.env` and only adds these settings):

```bash
curl -fsSL .../install.sh | sudo bash -s -- --monitoring \
  --alert-email ops@example.com \
  --telegram-chat -1001234567890 \
  --hc-url https://hc-ping.com/<your-check-uuid>
```

Each channel option turns monitoring on by itself; `--monitoring` alone turns it on with no channel (alerts then only show in Grafana under **Alerting → Alert rules**). By hand: add `monitoring` to `COMPOSE_PROFILES` in `.env` (`COMPOSE_PROFILES=monitoring`, or `https,monitoring` with HTTPS), fill in the settings below, and run `cd /opt/siemple && sudo docker compose up -d`. To turn it off again, take `monitoring` out of `COMPOSE_PROFILES`, run `sudo docker compose up -d --remove-orphans`, and Grafana removes its alert rules on the next start.

Always switch it through `COMPOSE_PROFILES` in `.env`. Grafana reads that setting to decide whether to set up the alerts, so `docker compose --profile monitoring up` on its own starts the containers but leaves the alerts off.

### Alert channels

| Channel           | Settings                                                                         | Gets                                                  |
| ----------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Email             | `ALERT_EMAIL_TO` (commas between addresses) plus the `SMTP_*` settings in `.env` | Every alert                                           |
| Telegram          | `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`                                      | Critical alerts (all alerts if it's the only channel) |
| Dead man's switch | `HC_PING_URL`                                                                    | healthchecks.io alerts you when the pings stop        |

Only channels whose settings are filled in are set up. **Alert email needs `SMTP_*` in `.env`**: Grafana sends the email itself and can't use the email set up in Settings → Email, which is stored encrypted in SIEMple's database.

For the dead man's switch, create a check at healthchecks.io with a period of 1 minute and a grace time of a few minutes, and use its ping URL.

### Finding a Telegram chat ID

Both Telegram setups below ask for a chat ID: the alerts SIEMple raises in the app, and the uptime alerts sent by Grafana. They are separate setups, so each needs its own entry, but the ID is found the same way.

1. Send your bot a message (a bot can't message you first), or add it to a group and post there. For a channel, add the bot as an administrator.
2. Open `https://api.telegram.org/bot<token>/getUpdates`, with `<token>` replaced by your bot's token, and copy the number after `"chat":{"id":`. If the result is empty, send the bot another message and reload.
3. That address contains your token, so don't share it. If it leaks, send `/revoke` to @BotFather and use the new token.

| Chat                    | The ID looks like |
| ----------------------- | ----------------- |
| Your own chat           | `123456789`       |
| A group                 | `-123456789`      |
| A supergroup or channel | `-1001234567890`  |
| A public channel        | `@channelname`    |

A group that is upgraded to a supergroup gets a new ID that starts with `-100`. If notifications start failing after that, find the ID again.

### Telegram alerts (uptime)

This is for the uptime alerts Grafana sends when SIEMple itself is unhealthy. It is set on the server. The alerts SIEMple raises about your agents are set up in the app instead: see [Telegram alerts in the app](#telegram-alerts-in-the-app). Setting up one does not set up the other.

1. **Create a bot.** In Telegram, send `/newbot` to [@BotFather](https://t.me/BotFather), pick a name and a username ending in `bot`, and keep the token it replies with. Treat it like a password.
2. **Find the chat ID.** Follow [Finding a Telegram chat ID](#finding-a-telegram-chat-id).
3. **Set it on the server.** Use the installer (`--telegram-chat <id>`; it asks for the token rather than taking it as an option, so it doesn't end up in your shell history, and unattended installs can set `SIEMPLE_TELEGRAM_TOKEN`), or put both in `/opt/siemple/.env` by hand and run `sudo docker compose up -d grafana`:

   ```bash
   TELEGRAM_BOT_TOKEN=123456789:AA...
   TELEGRAM_CHAT_ID=123456789
   ```

   Monitoring must be on (`monitoring` in `COMPOSE_PROFILES`). `sudo docker compose logs grafana | grep siemple:` should then say `alerts go to: … Telegram`.

4. **Check that it arrives.** In Grafana, **Alerting → Contact points → SIEMple Telegram → Test** sends a test message straight away. To test the whole path instead (a rule fires, the policy routes it, Telegram gets it), add `SIEMPLE_ALERT_TEST=1` to `.env` and run `sudo docker compose up -d grafana`: a critical **SIEMple – alert pipeline test** alert arrives within about a minute. Take the line out and run the same command again to remove the rule.

Each message shows whether the alert is firing or resolved, its severity, what happened and which service, with links to the rule in Grafana and to silence it.

**Rotating the token:** send `/revoke` to @BotFather and pick the bot (the old token stops working at once), put the new token in `TELEGRAM_BOT_TOKEN` in `.env`, and run `sudo docker compose up -d grafana`. The chat ID stays the same.

### Telegram alerts in the app

New alerts in SIEMple can be sent to Telegram from **Settings → Alerts**. This is separate from the uptime alerts above: it is set in the app, it is sent by the SIEMple server, and nothing in `.env` is needed except `SETTINGS_ENCRYPTION_KEY`, which encrypts the token. Saving it here does not set up the Grafana alerts.

1. **Create a bot** as in step 1 above, and keep the token.
2. **Let the bot see the chat.** Send the bot a message, or add it to the group and post there. For a channel, add the bot as an administrator.
3. **Fill in the form.** Paste the token into **Bot token**. Press **Find chat ID**, and pick your chat from the list: it fills the **Chat id** field. (If the list is empty, or you'd rather do it by hand, see [Finding a Telegram chat ID](#finding-a-telegram-chat-id).) Turn on **Send new alerts to Telegram** and save. SIEMple asks Telegram whether the token is valid when you save it, and refuses one Telegram rejects. The token is stored encrypted and never shown again; the saved bot's name is shown instead, with a **Check now** button that asks Telegram again (for a token saved before it was checked, or while Telegram was out of reach). A valid token doesn't prove the chat id is right, so only a test or a real alert clears a failing channel. If Telegram can't be reached at that moment the token is saved anyway and shows as not checked.
4. **Test it.** Use **Send test notification** at the bottom of the page. If it fails, the result names the cause and what to do, and the **Delivery** panel keeps showing it.

| The panel says                         | What to do                                                                                      |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Chat not found                         | Check the ID, send the bot a message first, or add it to the group                              |
| The bot was blocked or removed         | Unblock the bot, or add it back to the group or channel                                         |
| This bot has a webhook set             | The chat lookup can't read the bot's messages: enter the chat id by hand, or remove the webhook |
| The bot can't post in this chat        | Allow the bot to send messages in the group, or make it a channel administrator                 |
| The group was upgraded to a supergroup | Find the new ID, which starts with `-100`                                                       |
| Telegram rejected the bot token        | Copy the current token from @BotFather and replace it                                           |
| Telegram is rate-limiting this bot     | Nothing to do; it recovers by itself                                                            |
| SIEMple can't reach Telegram           | The server needs to connect to `api.telegram.org`: check DNS, firewall or proxy                 |

The server's own error text is kept under **Technical detail**, for anything the panel doesn't recognise.

**What a Telegram message looks like.** Severity comes first, so it shows in the notification preview, then what happened, then the facts and a link:

```
🟠 HIGH · New alert
sshd: brute force trying to get access to the system.

Rule 5712 · level 12
Agent: web-01 (001)
Events: 7 · first seen 2026-12-12 09:00 UTC
MITRE ATT&CK: T1110

Open: https://siem.example/alerts?alert=…
```

The marker is 🔴 for critical, 🟠 high, 🟡 medium and 🔵 low, and the word is always there too. Updates say what happened (`🔴 CRITICAL · Escalated to Tier 2 by Alice`), a late re-send says so under the header, and a digest or a channel notice has its own short layout. Times are in UTC. The text is plain, with no formatting, so a rule description is shown exactly as Wazuh wrote it. Email keeps its own layout.

**Updates to an alert.** New alerts are always sent. In Settings → Alerts, **Also notify when an alert is** adds messages for an alert being escalated to Tier 2, reopened, assigned or closed. Escalated and reopened are on by default. Escalation is sent at any severity; the others follow **Notify from**. Each message names who did it, for example "HIGH alert escalated to Tier 2 by Alice", and goes to the same chat and recipients as new alerts. Escalating doesn't change an alert's severity.

**A burst of alerts.** When many alerts come in at once, the first five new-alert messages to a channel within 2 minutes go out as usual, and the rest are held for 2 minutes and sent as **one digest**: how many came in, how many of each severity, and the five most frequent rules, each with how many alerts and on how many agents (one rule on nine agents is one line, "9 alerts on 9 agents"), with a link to the alert queue. **Critical alerts are never held.** Escalation, assignment and similar update messages are not held either. It applies to email and Telegram alike, and a held alert shows as **Held** on its channel card in the Delivery panel. Settings → Alerts has **Group a burst of alerts into one message** (on by default) and how many to send on their own first (2 to 50, 5 by default).

### The alerts

| Alert                             | Severity | Fires when                                                                                |
| --------------------------------- | -------- | ----------------------------------------------------------------------------------------- |
| Service down                      | critical | A check (api, web, enroll, wazuh-events, wazuh-api, postgres or redis) fails for 1 minute |
| Health check slow                 | warning  | The API's health check succeeds but takes over 1 second, for 3 minutes                    |
| Host CPU high                     | warning  | CPU above 90% for 10 minutes                                                              |
| Host memory high                  | warning  | Memory above 90% for 10 minutes                                                           |
| Host disk almost full             | warning  | A disk is more than 85% full for 5 minutes                                                |
| Metrics source unreachable        | warning  | Prometheus can't collect from one of its sources for 5 minutes                            |
| API error rate high               | warning  | Over 5% of API requests (and at least 5) fail with a 5xx status, for 5 minutes            |
| Log collection stopped            | warning  | No log line has reached Loki for 15 minutes (the heartbeat logs one every minute)         |
| Agent event ingest stopped        | critical | The ingest service has logged no status line for 10 minutes: new events aren't stored     |
| Agent events can't be stored      | warning  | Storing events has failed for 5 minutes (they wait in Wazuh's files meanwhile)            |
| Agent event ingest falling behind | warning  | Over 50 MB of events has been waiting to be stored for 10 minutes                         |

Critical alerts arrive about 1-2 minutes after the failure and repeat every hour until it's fixed; warnings repeat every 4 hours. A "resolved" message follows when it's fixed. If Prometheus itself stops, Grafana raises a **DatasourceError** alert for Service down, and the dead man's switch stops pinging. [docs/MONITORING_FIRE_DRILL.md](docs/MONITORING_FIRE_DRILL.md) walks through breaking each piece on purpose to check that alerts arrive.

### Host metrics on Docker Desktop

node-exporter reads the server's own CPU, memory and disk, which is right on Linux. On Docker Desktop it would see Docker's small virtual machine instead. On a Windows server, install [windows_exporter](https://github.com/prometheus-community/windows_exporter) on the PC (it listens on port 9182) and point Prometheus at it in `.env`:

```bash
HOST_METRICS_TARGET=host.docker.internal:9182
```

The host alerts and gauges understand both exporters' metrics.

## HTTPS

### With a public domain name

Point the domain's DNS at the server, make sure ports 80 and 443 are reachable from the internet, then install with:

```bash
curl -fsSL .../install.sh | sudo bash -s -- --domain siem.example.com
```

A [Caddy](https://caddyserver.com/) container takes ports 80 and 443, obtains and renews the certificate automatically, and redirects plain HTTP to HTTPS.

### Turning HTTPS on later

Edit `/opt/siemple/.env` and set these values together:

```ini
COMPOSE_PROFILES=https
DOMAIN=siem.example.com
APP_URL=https://siem.example.com
TRUSTED_PROXY=caddy
WEB_BIND=127.0.0.1
WEB_PORT=8080
GRAFANA_COOKIE_SECURE=true
```

Then apply them:

```bash
cd /opt/siemple && sudo docker compose up -d
```

Invitation and password-reset links use the address entered during first-time setup, which can't be changed from the interface yet. If you set up SIEMple over plain HTTP, those links keep pointing at the `http://` address until that's possible.

### On a private network

For an IP address or a name that only resolves on your network, Let's Encrypt can't issue a certificate. Caddy then uses its own local certificate authority instead, and browsers warn until that authority is trusted on each computer. Plain HTTP on a trusted network, or a reverse proxy you already run, are the alternatives.

> Only set `APP_URL` to `https://...` when SIEMple really is served over HTTPS. Sign-in cookies are then marked Secure, and a browser on a plain `http://` address drops them: everyone is signed out on every page reload.

## Everyday tasks

The installer keeps a copy of itself in the install folder:

| Task                                    | Command                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| See what's running                      | `sudo /opt/siemple/install.sh status`                                                            |
| Follow the application log              | `cd /opt/siemple && sudo docker compose logs -f api`                                             |
| Get a new setup token                   | `sudo /opt/siemple/install.sh token`                                                             |
| See or renew the enrollment certificate | `sudo /opt/siemple/install.sh enroll-cert` (add `--renew` for a new one)                         |
| Check SIEMple's health                  | Open `<your SIEMple address>/grafana/` (see [SIEMple health](#siemple-health-grafana))           |
| Back up                                 | `sudo /opt/siemple/install.sh backup`                                                            |
| Update                                  | `sudo /opt/siemple/install.sh update`                                                            |
| Stop SIEMple                            | `cd /opt/siemple && sudo docker compose stop`                                                    |
| Start it again                          | `cd /opt/siemple && sudo docker compose up -d`                                                   |
| An administrator is locked out          | `cd /opt/siemple && sudo docker compose exec api node dist/cli/reset-admin.js admin@example.com` |

The last one prints a password-reset link for that administrator, valid for 30 minutes and usable once.

SIEMple starts automatically when the server boots, as long as Docker does (`sudo systemctl enable docker`).

## Updating

```bash
sudo /opt/siemple/install.sh update                  # the newest release, release candidates included
sudo /opt/siemple/install.sh update --stable         # the newest stable release only
sudo /opt/siemple/install.sh update --version 1.3.0  # a specific release
```

Without `--version`, the newest release is the highest version number, so `0.5.0` beats `0.5.0-rc.2`, which beats `0.5.0-rc.1`. Release candidates are marked "pre-release" on GitHub; the update tells you when it picked one. **An update never goes to an older version than the one installed.** If the newest release is older, it stops before changing anything and says so; to go back on purpose, name the version with `--version`. If GitHub's release list can't be read, the update falls back to GitHub's latest stable release and says so.

An update backs up the database first, downloads the new release's compose file, adds any setting the new release requires to `.env` (generating it if it's a password; existing values are never changed), pulls the new images, and restarts. Database migrations for the new version run before the application starts; if one fails, the application isn't started, so it never runs against a half-upgraded database.

Each install is pinned to a version (`SIEMPLE_VERSION` in `.env`) and only changes when you run `update`.

From 0.1.1 on, the new release's own installer finishes the update, so its new settings and start-up checks apply straight away. Updating **from 0.1.0** is finished by the 0.1.0 installer, which doesn't know the newer settings yet: run `sudo /opt/siemple/install.sh update` a second time to add them (it changes nothing else). After that update, the old volume `siemple_alloy-data` is no longer used; remove it with `sudo docker volume rm siemple_alloy-data`.

**Going back to the previous version:** the update keeps the old compose file as `docker-compose.yml.previous`. Migrations aren't guaranteed to be reversible, so restore the backup taken before the update as well:

```bash
cd /opt/siemple
sudo cp docker-compose.yml.previous docker-compose.yml
sudo sed -i 's/^SIEMPLE_VERSION=.*/SIEMPLE_VERSION=1.2.0/' .env   # the version you came from
sudo ./install.sh restore backups/siemple-<date of the update>.dump
```

## Backups and restore

```bash
sudo /opt/siemple/install.sh backup
```

This writes these files to `/opt/siemple/backups/`, all readable by root only:

- `siemple-<date>-<time>.dump`: the whole database, compressed: every account, password hash, setting and audit record.
- `siemple-<date>-<time>-wazuh.tar.gz`: the Wazuh manager's agent registrations and keys, its API users and its configuration. Without it every agent would have to enroll again. The manager stops for the few seconds the copy takes; agents reconnect by themselves.
- `siemple-<date>-<time>-settings.key`: `SETTINGS_ENCRYPTION_KEY`, which decrypts the email password saved in Settings → Email. It's a separate file so that the dump on its own can't reveal that password: **store it apart from the dumps**. Losing it only means entering the email password again; nothing else depends on it.
- `siemple-<date>-<time>-volumes.tar.gz`: the stored logs and Grafana's own data (its users and any dashboards you saved). Loki and Grafana pause for the few seconds the copy takes; Alloy sends the lines from that pause once Loki is back.

`backup --no-logs` skips the logs and Grafana (the database and the Wazuh data are always saved), which is quicker when there are many logs; updates take that kind of backup. Copy backups to another machine regularly: a backup on the same disk doesn't survive that disk failing.

To run a backup every night at 02:00, add a line to root's crontab (`sudo crontab -e`):

```cron
0 2 * * * /opt/siemple/install.sh backup >> /var/log/siemple-backup.log 2>&1
```

Old backups aren't deleted automatically.

To restore:

```bash
sudo /opt/siemple/install.sh restore /opt/siemple/backups/siemple-20261117-020000.dump
```

This **replaces all current data** with the backup, after you confirm by typing `restore` (add `--yes` to skip the question in scripts). It takes a safety backup of the current data first, stops the application during the restore, and restores the database in a single transaction: if anything fails, the current data is left as it was. A backup from an older version is migrated forward when the application starts.

When the matching `-wazuh.tar.gz` sits next to the `.dump`, the Wazuh agents and keys are replaced from it too, and likewise the stored logs and Grafana's data from `-volumes.tar.gz`; without them, those stay as they are. A matching `-settings.key` puts that key back in `.env`, so a restored email password keeps working; without it, enter the email password again in Settings → Email.

The enrollment service's certificate (`/opt/siemple/enroll-tls`) isn't in backups: a new server makes its own, and links show its fingerprint. Links still pending when you move can't be used on the new server (their keys were encrypted with the old server's `ENROLL_KEY_SECRET`); reissue them from **Pending links**.

**Moving to a new server:** install SIEMple there, copy all the backup files across, and restore. Point `WAZUH_PUBLIC_ADDRESS` at the new server; agents keep their keys, but they connect to the address they were installed with, so give the new server the old one's IP or DNS name. The new install's own passwords and secrets are fine; everyone just signs in again. Grafana's sign-in comes from the backup, so it's the old server's Grafana password.

## Settings

All settings live in `/opt/siemple/.env`. Every one is described in that file (the template is [.env.example](.env.example)). After changing it, apply the change with:

```bash
cd /opt/siemple && sudo docker compose up -d
```

Settings you're most likely to change:

| Setting                                                                          | What it does                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_URL`                                                                        | The address people open. Starting with `https://` makes sign-in cookies Secure.                                                                                                                                                              |
| `WEB_PORT`, `WEB_BIND`                                                           | The port and network interface SIEMple listens on                                                                                                                                                                                            |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`              | Email from `.env`, shown read-only in Settings → Email. Leave empty to set email up in the web UI (see [Email](#email)).                                                                                                                     |
| `SETTINGS_ENCRYPTION_KEY`                                                        | Encrypts the email password saved in Settings → Email. Created by the installer; don't change it (the email password would have to be entered again).                                                                                        |
| `WAZUH_PUBLIC_ADDRESS`                                                           | The IP or name agents use to reach this server; it goes into every generated agent command                                                                                                                                                   |
| `WAZUH_ENROLLMENT_PASSWORD`                                                      | The password agents present when they enroll. Changing it makes older commands stop working.                                                                                                                                                 |
| `WAZUH_API_PASSWORD`                                                             | SIEMple's password on the Wazuh manager's API (internal only). Applied each time the manager starts.                                                                                                                                         |
| `WAZUH_AGENT_VERSION`                                                            | Agent version to install only if the manager doesn't report its own: `4.14.10` by default                                                                                                                                                    |
| `ENROLL_PUBLIC_URL`                                                              | Where enrollment links point: `https://<WAZUH_PUBLIC_ADDRESS>:8443` by default. Set it when agent machines reach this server by another name. Run `install.sh enroll-cert --renew` after changing it, so the certificate names the new host. |
| `ENROLL_BIND`, `ENROLL_PUBLISH_PORT`                                             | The interface and port the enrollment service listens on: `0.0.0.0` and `8443` by default                                                                                                                                                    |
| `ENROLL_RATE_LIMIT_STATUS`, `ENROLL_RATE_LIMIT_PAGE`, `ENROLL_RATE_LIMIT_SCRIPT` | Per-IP request limits for enrollment links (see [Docker Desktop and client IPs](#docker-desktop-and-client-ips))                                                                                                                             |
| `ENROLL_KEY_SECRET`, `ENROLL_DB_PASSWORD`                                        | Created by the installer: the key that protects pending agents' keys, and the enrollment service's database password. Changing `ENROLL_KEY_SECRET` makes pending links unusable (reissue them).                                              |
| `INGEST_DB_PASSWORD`                                                             | Created by the installer: the ingest service's database password (it may only add events)                                                                                                                                                    |
| `EVENTS_RETENTION_DAYS`                                                          | Days of agent events to keep: 90 by default, up to 3650 ([Agent events](#keeping-events-and-disk-space))                                                                                                                                     |
| `ALERT_NOTIFICATION_RETENTION_DAYS`                                              | Days of sent and failed alert notifications to keep: 90 by default, up to 3650. Pending ones are never removed                                                                                                                               |
| `SCA_SCORE_RETENTION_DAYS`                                                       | Days of configuration assessment (SCA) scores to keep: 365 by default, from 30 to 3650. A machine's current score is always kept                                                                                                             |
| `LOG_LEVEL`                                                                      | `debug` for more detail, `warn` for less                                                                                                                                                                                                     |
| `LOKI_RETENTION`                                                                 | How long SIEMple's own logs are kept, in hours: `336h` (14 days) by default                                                                                                                                                                  |
| `DOCKER_SOCKET`                                                                  | The Docker socket the read-only proxy uses: `/var/run/docker.sock` by default; for rootless Docker, e.g. `/run/user/1000/docker.sock`                                                                                                        |
| `SIEMPLE_ENV`                                                                    | The `env` label on every log line: `production` by default                                                                                                                                                                                   |
| `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD`                                   | Grafana's first sign-in. Only read on its very first start; afterwards change the password inside Grafana.                                                                                                                                   |
| `GRAFANA_COOKIE_SECURE`                                                          | `true` with HTTPS, so Grafana's sign-in cookie is only sent over HTTPS                                                                                                                                                                       |
| `COMPOSE_PROFILES`                                                               | Optional parts, separated by commas: `https` (Caddy) and `monitoring` (see [Monitoring and alerts](#monitoring-and-alerts))                                                                                                                  |
| `ALERT_EMAIL_TO`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `HC_PING_URL`        | Where monitoring alerts go; only channels that are filled in are set up                                                                                                                                                                      |
| `SIEMPLE_ALERT_TEST`                                                             | `1` adds an alert that always fires, to check that alerts reach your channels ([Telegram alerts](#telegram-alerts-uptime)); remove it afterwards                                                                                             |
| `HOST_METRICS_TARGET`                                                            | Where Prometheus reads host metrics: the bundled `node-exporter:9100` by default; `host.docker.internal:9182` for windows_exporter on Docker Desktop                                                                                         |
| `PROMETHEUS_RETENTION`                                                           | How long Prometheus keeps its data: `15d` by default                                                                                                                                                                                         |

Don't change `POSTGRES_PASSWORD`, `POSTGRES_USER` or `POSTGRES_DB` after the first start: the database was created with them. Changing `JWT_SECRET` signs everyone out.

## Installing without the script

1. Create a folder and download the release files into it. `env.example` is saved as `.env`:

   ```bash
   mkdir -p /opt/siemple && cd /opt/siemple
   base=https://github.com/AjayKrishna9633/Siem-development/releases/latest/download
   curl -fsSLO $base/docker-compose.yml
   curl -fsSL $base/env.example -o .env
   chmod 600 .env
   ```

2. Fill in the four required values in `.env` (generate each with `openssl rand -hex 32`): `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `JWT_SECRET`, `GRAFANA_ADMIN_PASSWORD`. Set `APP_URL` to the address people will use.
3. Start SIEMple, then read the setup token from the log:

   ```bash
   docker compose up -d --wait
   docker compose logs api | grep "setup token"
   ```

## Running on your own PC (Windows, Mac or Linux)

This turns any computer with Docker into the SIEMple server for your network, built from the source code. It doesn't need a published release, and it works on Windows and Mac, where `install.sh` doesn't run. Every command below works in PowerShell, Command Prompt and Linux or Mac terminals unless it says otherwise, and runs from the project folder.

### 1. Prepare the server PC

- Install [Git](https://git-scm.com/downloads) and [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows or Mac) or [Docker Engine](https://docs.docker.com/engine/install/) (Linux). Docker Desktop is free for personal use, education and small businesses; larger companies need a paid subscription.
- **Start Docker automatically.** Docker Desktop: Settings → General → turn on _Start Docker Desktop when you sign in_. Linux: `sudo systemctl enable docker`.
- **Give the PC a fixed address on your network.** In your router's settings, reserve its current IP address for it (often called a DHCP reservation). The address goes into the invitation and password-reset links SIEMple sends, and those can't be changed after setup yet, so it mustn't change.
- **Stop it sleeping.** Windows: Settings → System → Power → set sleep to _Never_ when plugged in. Mac: System Settings → Energy → turn on _Prevent automatic sleeping_.

Find the PC's address with `ipconfig` (Windows, the _IPv4 Address_ line), `ipconfig getifaddr en0` (Mac) or `hostname -I` (Linux). The examples below use `192.168.1.20`.

### 2. Get the code

```bash
git clone https://github.com/AjayKrishna9633/Siem-development.git
cd Siem-development
git checkout feat/docker
```

`git checkout feat/docker` is needed only until the Docker files are merged into `main`.

### 3. Create the settings file

Copy the template: `copy .env.example .env` on Windows, `cp .env.example .env` on Linux or Mac. Then open `.env` in a text editor and set:

```ini
POSTGRES_PASSWORD=<random letters and digits>
REDIS_PASSWORD=<random letters and digits>
JWT_SECRET=<random letters and digits, at least 32>
GRAFANA_ADMIN_PASSWORD=<random letters and digits>
WAZUH_API_PASSWORD=<see below>
WAZUH_ENROLLMENT_PASSWORD=<see below>
WAZUH_PUBLIC_ADDRESS=192.168.1.20
SETTINGS_ENCRYPTION_KEY=<see below>
ENROLL_KEY_SECRET=<see below>
ENROLL_DB_PASSWORD=<random letters and digits>
APP_URL=http://192.168.1.20
```

Generate each secret with:

- **Windows (PowerShell):** `-join ((1..32) | % { '{0:x2}' -f (Get-Random -Max 256) })`
- **Linux or Mac:** `openssl rand -hex 32`

The two Wazuh passwords need an uppercase letter, a lowercase letter, a digit and a symbol, and must stay inside shell quotes, so generate them with:

- **Windows (PowerShell):** `'Aa1-' + -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 28 | % { [char]$_ })`
- **Linux or Mac:** `printf 'Aa1-%s\n' "$(LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 28)"`

`SETTINGS_ENCRYPTION_KEY` and `ENROLL_KEY_SECRET` are base64 instead (make a different one for each):

- **Windows (PowerShell):** `[Convert]::ToBase64String((1..32 | % { [byte](Get-Random -Max 256) }))`
- **Linux or Mac:** `openssl rand -base64 32`

The enrollment service also needs its certificate in an `enroll-tls` folder next to `docker-compose.yml` (the installer makes it on a server). With `openssl` (on Windows it comes with Git for Windows, in Git Bash), from the repo folder, using your `WAZUH_PUBLIC_ADDRESS`:

```bash
mkdir enroll-tls
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 825 \
  -subj "/CN=SIEMple enrollment" -addext "subjectAltName=IP:192.168.1.20" \
  -keyout enroll-tls/key.pem -out enroll-tls/cert.pem
```

Use `DNS:name` instead of `IP:...` for a host name. On Linux, also make the key readable by the service only: `sudo chown 10001:10001 enroll-tls/key.pem && chmod 600 enroll-tls/key.pem`.

If port 80 is already taken on this PC (by IIS or another web server, for example), also set `WEB_PORT=8080` and add `:8080` to `APP_URL`.

### 4. Build and start SIEMple

```bash
docker compose up -d --build --wait
```

The first build takes a few minutes. When the command returns, every container is healthy. Get the setup token:

```bash
docker compose exec api node dist/cli/setup-token.js
```

This prints a fresh token (any earlier one stops working). Open `http://localhost` on the server, enter the token, and when asked for the address people will use, enter your `APP_URL` (`http://192.168.1.20`).

The SIEMple Health dashboard is at `http://192.168.1.20/grafana/`: sign in as `admin` with your `GRAFANA_ADMIN_PASSWORD` (see [SIEMple health](#siemple-health-grafana)).

### 5. Let other computers connect

Allow the web port through the server's firewall:

- **Windows:** in PowerShell opened as Administrator:

  ```powershell
  New-NetFirewallRule -DisplayName "SIEMple" -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow -Profile Private
  ```

  Your network must be set to _Private_ (Settings → Network & internet → your connection → _Private network_). Use your `WEB_PORT` if you changed it.

- **Mac:** System Settings → Network → Firewall → Options: allow incoming connections for Docker.
- **Linux:** `sudo ufw allow 80/tcp` (if `ufw` is active).

Then open `http://192.168.1.20` from any computer on the same network.

For agents, also allow TCP 1514, 1515 and 8443 the same way (on Windows, a second rule with `-LocalPort 1514,1515,8443`), then see [Adding agents](#adding-agents). Docker Desktop hides client IPs from the enrollment service; see [Docker Desktop and client IPs](#docker-desktop-and-client-ips).

### 6. Day-to-day commands

| Task                           | Command                                                                          |
| ------------------------------ | -------------------------------------------------------------------------------- |
| See what's running             | `docker compose ps`                                                              |
| Follow the application log     | `docker compose logs -f api`                                                     |
| Stop SIEMple                   | `docker compose stop`                                                            |
| Start it again                 | `docker compose up -d`                                                           |
| Get a new setup token          | `docker compose exec api node dist/cli/setup-token.js`                           |
| An administrator is locked out | `docker compose exec api node dist/cli/reset-admin.js admin@example.com`         |
| Update to the latest code      | Back up first (below), then `git pull` and `docker compose up -d --build --wait` |

SIEMple restarts by itself whenever Docker starts. On Windows and Mac, Docker Desktop only runs while someone is signed in to the PC, so after a reboot someone has to sign in before SIEMple is back. For a server that must always be up, Linux is the better choice.

An update runs any new database migrations before the application starts.

### 7. Back up and restore

Back up (the dump is made inside the container and copied out, which keeps the file intact on Windows too):

```bash
mkdir backups
docker compose exec -T postgres pg_dump -U siemple -d siemple --format=custom -f /tmp/siemple.dump
docker compose cp postgres:/tmp/siemple.dump backups/siemple-2026-11-18.dump
```

Use a new file name each time, and copy backups to another machine. Don't redirect the output with `>` instead: Windows PowerShell rewrites it as text and the backup can't be restored.

Restore, which **replaces all current data** with the backup:

```bash
docker compose stop api web
docker compose cp backups/siemple-2026-11-18.dump postgres:/tmp/restore.dump
docker compose exec -T postgres pg_restore -U siemple -d siemple --clean --if-exists --no-owner --single-transaction /tmp/restore.dump
docker compose up -d --wait
```

The restore runs in one transaction: if it fails, the current data is left as it was.

These commands cover the database only. The stored logs and Grafana's data stay in the `siemple_loki-data` and `siemple_grafana-data` Docker volumes; on Linux, `install.sh backup` (above) saves those as well.

## Uninstalling

```bash
sudo /opt/siemple/install.sh uninstall           # stop and remove the containers; data and settings stay
sudo /opt/siemple/install.sh uninstall --purge   # also delete the database, logs, Grafana, certificates, images and .env
```

`--purge` asks you to type `delete` first. Backups in `/opt/siemple/backups` are always kept.

## Troubleshooting

**`port is already allocated` while starting.** Something else uses port 80 (often another web server). Pick another port: set `WEB_PORT=8080` in `.env` and run `docker compose up -d`, or reinstall with `--port 8080`.

**Emails aren't sent.** Open Settings → Email and send a test email; the result names the cause. See [When the test email fails](#when-the-test-email-fails).

**Alerts don't arrive by email or Telegram.** Open Settings → Alerts and look at the Delivery panel. It shows, for each channel, how many notifications were sent, failed or are being retried in the last 24 hours, the last error, and the alerts that were missed. An administrator also sees a warning on the Alerts page while a channel is not delivering. Since an admin may not open either page, SIEMple also tells the alert recipients once, through the _other_ channel (an email if Telegram breaks, a Telegram message if email does), with the cause and what to do, and again when it recovers. That needs both channels turned on, and can be switched off with **Tell the recipients when a channel stops delivering** in Settings → Alerts. A test that fails on a channel with no failed notifications doesn't send it: you're already looking. The usual causes are a wrong chat id (Telegram says "chat not found"), a revoked bot token, or a server that can't reach `api.telegram.org` or the mail server. After fixing it, **Send test notification** confirms the channel: a test that goes through clears the warning, and a test that fails turns a working channel red, with the cause. The panel shows the last test for each channel. Alerts that failed to reach the channel in the last 24 hours can then be sent late: once the channel is no longer failing, its card in the Delivery panel offers **Re-send N missed alerts**. It sends the newest 20 new-alert messages for alerts that are still open, oldest first, each marked "Sent late", after asking you to confirm. Alerts that have been resolved since, and escalation, assignment and similar update messages, are not re-sent. While a channel is still failing the button is off: send a test notification first.

**The installer says SIEMple didn't become healthy.** It shows the recent logs of the services that failed. The application log usually names the problem:

```bash
cd /opt/siemple && sudo docker compose ps -a && sudo docker compose logs --tail 50 migrate api
```

**"Can't talk to Docker".** Docker isn't running (`sudo systemctl start docker`), or the script isn't running as root or as a member of the `docker` group.

**Everyone is signed out whenever the page reloads.** `APP_URL` starts with `https://`, but SIEMple is being opened over plain `http://`. Make the two match.

**The page doesn't load from other computers.** Check the server's firewall allows the web port (for example `sudo ufw allow 80/tcp`), and that `WEB_BIND` isn't `127.0.0.1` in plain HTTP mode.

**The setup token doesn't work.** A newer one was issued when SIEMple restarted. Run `sudo /opt/siemple/install.sh token` and use the token it prints.

**Grafana says the password is wrong after I changed `GRAFANA_ADMIN_PASSWORD`.** That setting is only read on Grafana's first start. Reset the password with the command under [SIEMple health](#siemple-health-grafana).

**An agent doesn't show up.** See [If the agent doesn't connect](#if-the-agent-doesnt-connect).

**An enrollment link doesn't work.** See [If a link doesn't work](#if-a-link-doesnt-work).

**The installer says openssl is needed.** It creates the enrollment service's certificate with it. Install it (`sudo apt-get install openssl` or `sudo dnf install openssl`) and run the installer again.

**The installer says Grafana is still finishing its first start.** SIEMple itself is running; Grafana is setting up its database, which can take a few minutes on a slow disk. Check `sudo /opt/siemple/install.sh status` after a while. If it stays unhealthy, `cd /opt/siemple && sudo docker compose logs grafana` shows why.

**Grafana shows no logs.** Loki needs about 20 seconds after starting before it answers; Alloy keeps the lines until then. Check the time range at the top right, then `sudo docker compose ps alloy docker-socket-proxy` (both should be up) and `sudo docker compose logs alloy`. `403 Forbidden` there means the proxy refused a request Alloy needs. With rootless Docker, set `DOCKER_SOCKET` in `.env` to your socket and run `sudo docker compose up -d`.

## Security notes

- Only the web port (or ports 80 and 443 with HTTPS), the agent ports 1514 and 1515, and the enrollment port 8443 are published. The database, Redis, Loki, Alloy, the API and the Wazuh manager's API are reachable only from inside Docker's private network; Grafana only through `/grafana/`, behind its own sign-in.
- Agents can only enroll with the enrollment password, which is part of every generated command: treat those commands as secrets. SIEMple checks the Wazuh API's certificate against a private certificate authority the manager creates on its first start.
- **Enrollment links** carry no password. Each works once and for 24 hours, SIEMple stores only a hash of it, and the agent's key is kept encrypted (`ENROLL_KEY_SECRET`) until its script is downloaded. Unknown, expired, used and revoked links all get the same answer, and every attempt is in the audit log without the link itself.
- The **enrollment service** is a separate container with its own database role. It can read only the enrollment tables, mark a link used, and add allowlisted entries to the audit log, and it can reach only the database. It holds none of SIEMple's other secrets and never talks to Wazuh. Its TLS key is readable by that container alone, and requests are rate-limited per client IP (see [Docker Desktop and client IPs](#docker-desktop-and-client-ips)).
- Nothing outside SIEMple can send logs in: there is no ingest API or syslog port.
- Alloy reads logs through a read-only Docker API proxy, the only container with the Docker socket. It allows reading containers and networks and nothing else, sits on a private network only Alloy can reach, and publishes no port (see [How Alloy reads the logs](#siemple-health-grafana)).
- Grafana's image ships with known vulnerabilities in Grafana's own components that only a new Grafana release can fix; SIEMple moves to new Grafana versions as they're published. Keep it behind the sign-in and up to date.
- `.env` holds every secret and is readable by root only. Don't copy it anywhere it could be read by others.
- The email password saved in Settings → Email is encrypted (AES-256-GCM) with `SETTINGS_ENCRYPTION_KEY`, decrypted only in memory while sending, and never returned by the API or written to logs or the audit log.
- Backups contain everything SIEMple stores. Keep them as protected as the server.
- The containers run with reduced privileges: the API runs as an unprivileged user on a read-only filesystem.
- Install updates when they're released: `sudo /opt/siemple/install.sh update`.
