#!/usr/bin/env bash
# CI: starts Grafana (built from grafana/) with Loki and Prometheus under the monitoring profile and
# checks that every alert rule, contact point and the policy load, and that every rule's query
# runs (a PromQL or LogQL mistake shows as rule health "error"). Then restarts Grafana with
# monitoring off and checks that the rules and the Prometheus data source are gone.
# Run from the repository root with a filled-in .env (the workflow's compose step makes one).
set -euo pipefail

export SIEMPLE_GRAFANA_IMAGE=siemple-grafana-ci SIEMPLE_VERSION=ci
password="$(sed -n 's/^GRAFANA_ADMIN_PASSWORD=//p' .env)"
compose() { docker compose "$@"; }
api() { compose exec -T grafana wget -qO- "http://admin:$password@127.0.0.1:3000/grafana$1"; }
fail() {
  echo "::error::$*"
  compose logs grafana | tail -50
  exit 1
}
# Reads the whole log before searching. "compose logs | grep -q" stops reading at the first match,
# which can break compose's next write, and pipefail then reports a line that is there as missing.
grafana_logged() {
  local logs
  logs="$(compose logs grafana)" || fail "couldn't read Grafana's log"
  grep -q "$1" <<< "$logs"
}
wait_healthy() {
  for _ in $(seq 1 100); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$(compose ps -q grafana)")" = healthy ] && return
    sleep 3
  done
  fail "Grafana didn't become healthy"
}
trap 'compose --profile monitoring down -v > /dev/null 2>&1 || true' EXIT

compose build grafana
on_env=(env COMPOSE_PROFILES=monitoring SMTP_HOST=smtp.example.com ALERT_EMAIL_TO=ops@example.com
  TELEGRAM_BOT_TOKEN=123456:ci-token TELEGRAM_CHAT_ID=-1001234)

echo "== monitoring on, both channels, with the pipeline test rule"
export SIEMPLE_ALERT_TEST=1
"${on_env[@]}" docker compose up -d --no-deps loki prometheus blackbox grafana
wait_healthy
grafana_logged 'siemple: monitoring is on; alerts go to: email Telegram' \
  || fail "start.sh didn't set up both channels"

[ "$(api /api/v1/provisioning/alert-rules | jq length)" = 12 ] || fail "expected 11 alert rules and the test rule"
[ "$(api /api/v1/provisioning/contact-points | jq '[.[].uid] | sort | join(",")' -r)" = siemple-email,siemple-telegram ] \
  || fail "expected the email and Telegram contact points"
# Root: email (warnings). Critical: a route per channel, repeating hourly.
[ "$(api /api/v1/provisioning/policies | jq -r '[.receiver, (.routes[] | .receiver + "/" + .repeat_interval)] | join("|")')" \
  = 'SIEMple email|SIEMple Telegram/1h|SIEMple email/1h' ] \
  || fail "unexpected notification policy"
api '/api/search?query=SIEMple%20Uptime' | jq -e 'length == 1' > /dev/null || fail "Uptime dashboard missing"
api /api/v1/provisioning/templates | jq -e 'map(.name) | index("siemple.telegram") != null' > /dev/null \
  || fail "the siemple.telegram message template is missing"
api /api/v1/provisioning/contact-points \
  | jq -e '.[] | select(.uid == "siemple-telegram") | .settings.message | test("siemple.telegram")' > /dev/null \
  || fail "the Telegram contact point doesn't use the siemple.telegram template"

# Rules evaluate every 30-60 s; Loki may still be starting at the first evaluation.
rules=''
for _ in $(seq 1 30); do
  rules="$(api /api/prometheus/grafana/api/v1/rules | jq -r '.data.groups[].rules[] | "\(.health)|\(.name)|\(.lastError // "")"')"
  if [ "$(grep -c '^ok|' <<< "$rules")" = 12 ]; then break; fi
  sleep 5
done
echo "$rules"
[ "$(grep -c '^ok|' <<< "$rules")" = 12 ] || fail "not every alert rule evaluates cleanly (see above)"
if grafana_logged 'Error in expanding template'; then fail "an alert annotation template doesn't expand"; fi

echo "== test rule off again"
unset SIEMPLE_ALERT_TEST
"${on_env[@]}" docker compose up -d --no-deps grafana
wait_healthy
[ "$(api /api/v1/provisioning/alert-rules | jq length)" = 11 ] \
  || fail "the test rule is left after removing SIEMPLE_ALERT_TEST"

echo "== monitoring off"
COMPOSE_PROFILES='' docker compose up -d --no-deps grafana
wait_healthy
[ "$(api /api/v1/provisioning/alert-rules | jq length)" = 0 ] || fail "rules left after turning monitoring off"
api /api/datasources | jq -e 'map(.name) | index("Prometheus") == null' > /dev/null \
  || fail "Prometheus data source left after turning monitoring off"
api /api/v1/provisioning/templates | jq -e 'map(.name) | index("siemple.telegram") == null' > /dev/null \
  || fail "message template left after turning monitoring off"
echo "Grafana monitoring files load and evaluate cleanly."
