# Monitoring fire drill

Break each piece of SIEMple on purpose and check that the right alert arrives, then that it resolves. Run it after turning monitoring on, after changing an alert channel, and after an update that touches monitoring. It takes about 30 minutes, most of it waiting for the log check; steps 2 to 5 run while that one waits.

Everything here interrupts SIEMple for a few minutes: run it on a test install, or in a quiet hour on a real one. Agents buffer events while the manager is down and send them when it's back.

## Before you start

- [ ] Monitoring is on: `sudo /opt/siemple/install.sh status` shows `Monitoring: on; alerts go to …` with the channels you expect, and the `prometheus`, `blackbox`, `node-exporter` and `heartbeat` containers are running.
- [ ] **Grafana → Dashboards → SIEMple → SIEMple Uptime**: every service shows **Up**, and the host gauges show numbers (not "No data").
- [ ] **Grafana → Alerting → Alert rules**, folder SIEMple: 8 rules, none firing, none with an error.
- [ ] If you use the dead man's switch: the check on healthchecks.io shows recent pings, and `docker compose logs --tail 3 heartbeat` (in `/opt/siemple`) says `heartbeat: ok, pinged`.

Commands below run in `/opt/siemple` with `sudo`. The times are from a run on 2026-12-03 (Docker Desktop, email through a local test mail server); yours should be close.

**Timing rules worth knowing.** Each service is its own alert group. The first alert for a group arrives about 2 minutes after the failure; after that, Grafana sends at most one message per group every 5 minutes. So a resolved message comes up to 5 minutes after the fix, and if the same service fails again within 5 minutes of its last message, the new alert waits for that 5-minute mark. Don't restart Grafana in the middle of the drill: an alert that is resolving while Grafana restarts can lose its resolved message (the alert itself still clears; check **Alerting → Alert rules**), and if the very same alert fires again afterwards, Grafana treats it as already sent and holds it until the hourly repeat.

## 1. Log collection (start this first: it takes about 17 minutes)

- [ ] `docker compose stop alloy`
- [ ] After about 17 minutes (measured: 17 min 24 s): a **warning** email, `[FIRING:1] Log collection stopped`. Telegram gets it only if it's your only channel.
- [ ] `docker compose start alloy`. A resolved email follows within about 5 minutes.

## 1b. Agent event ingest (start it together with step 1: it takes about 11 minutes)

- [ ] `docker compose stop ingest`
- [ ] After about 11 minutes (measured: 11 min 11 s): a **critical** alert, `Agent event ingest stopped`, on every channel. **SIEMple Uptime** shows **Agent event ingest: Stopped**.
- [ ] `docker compose start ingest`. It carries on from where it stopped (nothing is lost), its status line is back within a minute, and the alert resolves within about 5 minutes.

## 2. A service is down

- [ ] `docker compose stop api`
- [ ] Within about 2 minutes (measured: 1 min 46 s): a **critical** alert, `Service down` for `api`, on every channel.
- [ ] The Uptime dashboard shows api as **Down**.
- [ ] `docker compose start api`. A resolved message follows within about 5 minutes (measured: 4 min 52 s).

## 3. The database is down

- [ ] `docker compose stop postgres`
- [ ] Within about 2 minutes (measured: 1 min 52 s): `Service down` for `postgres`, and also for `api` (its health check checks the database) and `enroll`. If api's alert from step 2 was sent less than 5 minutes ago, api's message waits for that 5-minute mark.
- [ ] `docker compose start postgres`. The API and the enrollment service reconnect by themselves (measured: under 20 s), and all three resolve. If the database stays down for over 5 minutes while agents are sending events, a warning `Agent events can't be stored` follows too (measured: 5 min 29 s); once the database is back the waiting events are stored, none lost.

## 4. The Wazuh manager is down

- [ ] `docker compose stop wazuh-manager`
- [ ] Within about 2 minutes (measured: 1 min 30 s and 2 min): `Service down` for `wazuh-api` (port 55000) and `wazuh-events` (port 1514).
- [ ] `docker compose start wazuh-manager`. Both resolve once it's accepting connections (it can take a minute to start).

## 5. Prometheus is down

- [ ] `docker compose stop prometheus`
- [ ] Within about 2 minutes (measured: 2 min 01 s): a critical **DatasourceError** alert for the Service down rule.
- [ ] Within a minute, the heartbeat logs `Grafana or Prometheus is not healthy; not pinging`, and after its grace time healthchecks.io alerts you.
- [ ] `docker compose start prometheus`. The heartbeat pings again within a minute, and DatasourceError resolves within about 5 minutes.

## 6. The whole server (dead man's switch)

Only if `HC_PING_URL` is set. Wait until everything above has resolved first (see the timing rules).

- [ ] `docker compose stop grafana` (or shut the server down). Within a minute the heartbeat logs `not pinging`.
- [ ] healthchecks.io alerts you after its period plus grace time. Nothing comes from SIEMple itself: that's the point.
- [ ] `docker compose start grafana`. healthchecks.io reports the check up again.

## Optional: host alerts

These need the host to be under real load, so they're easiest to check by lowering a threshold for a moment instead: in **Alerting → Alert rules**, open **Host disk almost full**, choose **More → Duplicate**, set the threshold to `1`, save it in the SIEMple folder, and wait about 5 minutes for the warning email. Delete the copy afterwards.

## Afterwards

- [ ] **Alerting → Alert rules**: nothing firing.
- [ ] **SIEMple Uptime**: every service **Up**.
- [ ] `sudo /opt/siemple/install.sh status`: every container running and healthy.

## If an alert didn't arrive

- **Grafana → Alerting → Alert rules**: is the rule firing? If not, check its query in **Explore** (data source Prometheus or Loki).
- **Firing but no message**: `docker compose logs grafana | grep -i notify` shows the delivery errors (wrong SMTP settings, wrong Telegram token or chat ID).
- **No email at all**: check `ALERT_EMAIL_TO` and the `SMTP_*` settings in `.env`. The email set up in Settings → Email isn't used for alerts.
- **No Telegram message**: the bot must be in the chat (or you must have messaged it first), and group chat IDs start with `-`.
- **Nothing changed after editing `.env`**: run `docker compose up -d`. Grafana sets up the alert channels when it starts.
