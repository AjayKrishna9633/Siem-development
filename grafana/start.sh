#!/bin/sh
# Builds this start's provisioning folder, then hands over to Grafana's own /run.sh.
#
# Monitoring (COMPOSE_PROFILES contains "monitoring") adds the Prometheus data source, the alert
# rules, the Uptime dashboard, and a contact point for each channel whose settings are filled in.
# Grafana's provisioning files can't skip a channel on their own, so this script picks the files.
# Secrets are never written here: the files name ${TELEGRAM_BOT_TOKEN} etc. and Grafana fills them in.
set -eu

src=/usr/share/siemple/monitoring
out=/tmp/siemple-provisioning

rm -rf "$out"
cp -R /etc/grafana/provisioning "$out"
mkdir -p "$out/alerting"

case ",${SIEMPLE_PROFILES:-}," in
  *,monitoring,*) monitoring=1 ;;
  *) monitoring=0 ;;
esac

log() { echo "siemple: $*" >&2; }

if [ "$monitoring" = 0 ]; then
  # Rules and policies stay in Grafana's database after their files go, so remove them explicitly.
  cp "$src/off/datasource.yaml" "$out/datasources/siemple-prometheus-off.yaml"
  cp "$src/off/alerting.yaml" "$out/alerting/siemple-off.yaml"
  log 'monitoring is off (COMPOSE_PROFILES has no "monitoring")'
else
  cp "$src/datasource.yaml" "$out/datasources/siemple-prometheus.yaml"
  cp "$src/dashboards.yaml" "$out/dashboards/siemple-monitoring.yaml"
  cp "$src/rules.yaml" "$out/alerting/siemple-rules.yaml"
  cp "$src/templates.yaml" "$out/alerting/siemple-templates.yaml"

  # The always-firing test rule, only while SIEMPLE_ALERT_TEST=1; otherwise remove it from the database.
  if [ "${SIEMPLE_ALERT_TEST:-}" = 1 ]; then
    cp "$src/test-rule.yaml" "$out/alerting/siemple-test-rule.yaml"
    log 'SIEMPLE_ALERT_TEST=1: the "alert pipeline test" rule is on and fires until you remove it'
  else
    printf 'apiVersion: 1\ndeleteRules:\n  - orgId: 1\n    uid: siemple-pipeline-test\n' \
      > "$out/alerting/siemple-test-rule-off.yaml"
  fi

  email='' telegram=''
  if [ -n "${SMTP_HOST:-}" ] && [ -n "${ALERT_EMAIL_TO:-}" ]; then
    email='SIEMple email'
    cp "$src/contact-email.yaml" "$out/alerting/siemple-contact-email.yaml"

    # Grafana's own SMTP settings, from the SMTP_* settings SIEMple already uses.
    from="${SMTP_FROM:-${SMTP_USER:-}}"
    case "$from" in
      *'<'*'>'*)
        address="${from##*<}"
        address="${address%%>*}"
        name="$(printf '%s' "${from%%<*}" | sed -e 's/^[[:space:]"]*//' -e 's/[[:space:]"]*$//')"
        ;;
      *) address="$from" name='' ;;
    esac
    export GF_SMTP_ENABLED=true
    export GF_SMTP_HOST="$SMTP_HOST:${SMTP_PORT:-587}"
    export GF_SMTP_USER="${SMTP_USER:-}"
    export GF_SMTP_PASSWORD="${SMTP_PASSWORD:-}"
    export GF_SMTP_FROM_ADDRESS="$address"
    export GF_SMTP_FROM_NAME="${name:-SIEMple}"
  fi
  if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ]; then
    telegram='SIEMple Telegram'
    cp "$src/contact-telegram.yaml" "$out/alerting/siemple-contact-telegram.yaml"
  fi

  # Critical alerts go to every channel and repeat hourly; warnings go to the root receiver (email,
  # or Telegram when it's the only channel) and repeat every 4 hours. The hourly repeat also bounds
  # how long Grafana stays quiet after a restart lost an alert's resolved message.
  policies="$out/alerting/siemple-policies.yaml"
  root="${email:-$telegram}"
  routes='    routes:'
  for receiver in "$telegram" "$email"; do
    [ -n "$receiver" ] || continue
    routes="$routes
      - receiver: $receiver
        object_matchers: [['severity', '=', 'critical']]
        continue: true
        repeat_interval: 1h"
  done

  if [ -n "$root" ]; then
    cat > "$policies" <<EOF
apiVersion: 1
policies:
  - orgId: 1
    receiver: $root
    group_by: [grafana_folder, alertname, service]
    group_wait: 30s
    group_interval: 5m
    repeat_interval: 4h
$routes
EOF
    log "monitoring is on; alerts go to: ${email:+email }${telegram:+Telegram}"
  else
    printf 'apiVersion: 1\nresetPolicies: [1]\n' > "$policies"
    log 'monitoring is on, but no alert channel is set up (ALERT_EMAIL_TO with SMTP_HOST, or TELEGRAM_*): alerts show in Grafana only'
  fi
fi

export GF_PATHS_PROVISIONING="$out"
exec /run.sh "$@"
