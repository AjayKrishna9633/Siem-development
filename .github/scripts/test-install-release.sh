#!/usr/bin/env bash
# Checks how install.sh picks a release and refuses to go backwards, with a fake curl standing in
# for GitHub, so it needs no network. Run from the repository root.
set -uo pipefail

cd "$(dirname "$0")/../.." || exit 1
export SIEMPLE_INSTALL_SOURCED=1
# shellcheck source=/dev/null
. ./install.sh
set +e # the functions are checked by what they print and return, not by their own exit codes

failures=0
check() { # name, actual, expected
  if [ "$2" = "$3" ]; then
    printf 'ok    %s\n' "$1"
  else
    printf 'FAIL  %s\n      expected: %s\n      got:      %s\n' "$1" "$3" "$2"
    failures=$((failures + 1))
  fi
}

# What GitHub's /releases answers, trimmed to the lines that matter, in its pretty-printed shape
# (other objects nest inside each release, and none of them has these two keys).
release_json() { # tag prerelease ...
  local first=1
  printf '[\n'
  while [ $# -ge 2 ]; do
    [ "$first" = 1 ] || printf ',\n'
    first=0
    printf '  {\n    "url": "https://api.github.com/x",\n    "author": {\n      "login": "someone"\n    },\n'
    printf '    "tag_name": "%s",\n    "draft": false,\n    "prerelease": %s,\n' "$1" "$2"
    printf '    "assets": [\n      {\n        "name": "install.sh"\n      }\n    ]\n  }'
    shift 2
  done
  printf '\n]\n'
}

API_MODE=ok API_BODY='' LATEST_URL='' LATEST_OK=1
curl() {
  case "$*" in
    *api.github.com*)
      [ "$API_MODE" = ok ] || return 22
      printf '%s' "$API_BODY"
      ;;
    *releases/latest*)
      [ "$LATEST_OK" = 1 ] || return 22
      printf '%s' "$LATEST_URL"
      ;;
    *) return 2 ;;
  esac
}

serve() { API_MODE=ok API_BODY="$(release_json "$@")"; }
pick() { resolve_tag '' "${1:-0}" 2>/dev/null; }

# ── Which release is the newest ───────────────────────────────────────────────
serve v0.4.0-rc.1 true v0.5.0-rc.1 true v0.1.1-rc.1 false v0.1.0 false
check "newest release, release candidates included" "$(pick)" "v0.5.0-rc.1"
check "--stable takes the newest stable one" "$(pick 1)" "v0.1.1-rc.1"

serve v0.1.0 false v0.5.0-rc.1 true v0.4.0-rc.1 true
check "GitHub's order (by date) does not decide" "$(pick)" "v0.5.0-rc.1"

serve v1.0.0-rc.2 true v1.0.0 false v1.0.0-rc.10 true v0.9.9 false
check "a release beats its own release candidates" "$(pick)" "v1.0.0"

serve v1.0.0-rc.2 true v1.0.0-rc.10 true v1.0.0-rc.1 true
check "rc.10 is after rc.2" "$(pick)" "v1.0.0-rc.10"

serve v1.2.0 false v1.10.0 false v1.9.0 false
check "1.10.0 is after 1.9.0" "$(pick)" "v1.10.0"

serve v1.1.0-rc.1 true v1.0.0 false
check "a newer release candidate beats an older stable release" "$(pick)" "v1.1.0-rc.1"
check "--stable stays on the stable one" "$(pick 1)" "v1.0.0"

serve nightly false latest false v0.2.0 false weekly-2026 true
check "tags that are not versions are ignored" "$(pick)" "v0.2.0"

# ── An explicit version is used as given, without asking GitHub ───────────────
API_MODE=down
check "--version without a v" "$(resolve_tag 1.2.3)" "v1.2.3"
check "--version with a v" "$(resolve_tag v1.2.3)" "v1.2.3"
check "--version of a release candidate" "$(resolve_tag 0.5.0-rc.1)" "v0.5.0-rc.1"

# ── GitHub's list is not available: the latest stable release is the fallback ─
API_MODE=down LATEST_OK=1 LATEST_URL='https://github.com/AjayKrishna9633/Siem-development/releases/tag/v0.1.1-rc.1'
check "falls back to GitHub's latest when the list is down" "$(pick)" "v0.1.1-rc.1"
API_MODE=ok API_BODY='[]'
check "falls back when the list is empty" "$(pick)" "v0.1.1-rc.1"
API_MODE=ok API_BODY='{"message": "API rate limit exceeded"}'
check "falls back when GitHub answers with an error" "$(pick)" "v0.1.1-rc.1"

out="$( (API_MODE=down LATEST_OK=0; resolve_tag '' 0) 2>&1)"
check "says so when GitHub can't be reached at all" "$([[ "$out" == *"Couldn't reach GitHub"* ]] && echo yes)" "yes"

out="$( (API_MODE=down LATEST_URL='https://github.com/x/releases'; resolve_tag '' 0) 2>&1)"
check "says so when there is no release" "$([[ "$out" == *"No published release"* ]] && echo yes)" "yes"

# ── Comparing versions ────────────────────────────────────────────────────────
lt() { version_lt "$1" "$2" && echo yes || echo no; }
check "0.1.1-rc.1 < 0.5.0-rc.1" "$(lt 0.1.1-rc.1 0.5.0-rc.1)" yes
check "0.5.0-rc.1 < 0.1.1-rc.1" "$(lt 0.5.0-rc.1 0.1.1-rc.1)" no
check "1.0.0-rc.1 < 1.0.0" "$(lt 1.0.0-rc.1 1.0.0)" yes
check "1.0.0 < 1.0.0-rc.1" "$(lt 1.0.0 1.0.0-rc.1)" no
check "a version is not older than itself" "$(lt 0.5.0-rc.1 0.5.0-rc.1)" no
check "leading v is ignored" "$(lt v0.1.0 0.2.0)" yes
check "0.9.0 < 0.10.0" "$(lt 0.9.0 0.10.0)" yes

# ── An update never goes backwards by accident ────────────────────────────────
guard() { (refuse_downgrade "$@") 2>&1; echo "exit=$?"; }
out="$(guard 0.5.0-rc.1 v0.1.1-rc.1 '')"
check "an update to an older newest release stops" "$([[ "$out" == *"exit=1" ]] && echo yes)" yes
check "it says what to do" "$([[ "$out" == *"update --version 0.1.1-rc.1"* ]] && echo yes)" yes
check "it says nothing was changed" "$([[ "$out" == *"nothing was changed"* ]] && echo yes)" yes
out="$(guard 0.5.0-rc.1 v0.1.1-rc.1 0.1.1-rc.1)"
check "asking for the older version by name is allowed" "$([[ "$out" == *"exit=0" ]] && echo yes)" yes
check "and is announced" "$([[ "$out" == *"down to 0.1.1-rc.1"* ]] && echo yes)" yes
check "the same version goes on" "$(guard 0.5.0-rc.1 v0.5.0-rc.1 '' | tail -1)" "exit=0"
check "a newer version goes on" "$(guard 0.4.0-rc.1 v0.5.0-rc.1 '' | tail -1)" "exit=0"
check "an unknown installed version goes on" "$(guard '' v0.5.0-rc.1 '' | tail -1)" "exit=0"
check "a release candidate to its release goes on" "$(guard 1.0.0-rc.1 v1.0.0 '' | tail -1)" "exit=0"
check "a release back to its release candidate stops" "$(guard 1.0.0 v1.0.0-rc.1 '' | tail -1)" "exit=1"

if [ "$failures" -gt 0 ]; then
  printf '\n%s check(s) failed\n' "$failures"
  exit 1
fi
printf '\nAll install.sh release checks passed\n'
