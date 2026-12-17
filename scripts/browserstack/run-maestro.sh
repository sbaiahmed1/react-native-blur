#!/usr/bin/env bash
# Usage: run-maestro.sh <app.apk> <devices>
# Runs the example app's Maestro flows (example/.maestro) on BrowserStack App Automate
# and waits for the result. <devices> is a JSON array of BrowserStack device names,
# such as '["Google Pixel 8-14.0"]'. Needs BROWSERSTACK_USERNAME and BROWSERSTACK_ACCESS_KEY.
set -euo pipefail

APP=${1:?usage: run-maestro.sh <app.apk> <devices>}
DEVICES=${2:?usage: run-maestro.sh <app.apk> <devices>}
: "${BROWSERSTACK_USERNAME:?set BROWSERSTACK_USERNAME}"
: "${BROWSERSTACK_ACCESS_KEY:?set BROWSERSTACK_ACCESS_KEY}"
API=https://api-cloud.browserstack.com/app-automate/maestro/v2
PROJECT=${BROWSERSTACK_PROJECT:-react-native-blur}
TIMEOUT_SEC=${BROWSERSTACK_TIMEOUT_SEC:-2700}
# Holds the running build's ID, so a cleanup step can stop it if this script is killed.
BUILD_ID_FILE=${BROWSERSTACK_BUILD_ID_FILE:-}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)

jq -e 'type == "array" and length > 0' <<<"$DEVICES" >/dev/null ||
  { echo "run-maestro.sh: devices must be a non-empty JSON array" >&2; exit 1; }

# Prints the response, or BrowserStack's error message and fails. MAX_TIME bounds
# the whole request, so a stalled connection cannot outlast the polling timeout.
api() {
  local body
  if ! body=$(curl --fail-with-body --silent --show-error --connect-timeout 30 --max-time "${MAX_TIME:-60}" \
    -u "$BROWSERSTACK_USERNAME:$BROWSERSTACK_ACCESS_KEY" "$@"); then
    echo "run-maestro.sh: BrowserStack refused the request: $body" >&2
    return 1
  fi
  printf '%s\n' "$body"
}

# A device BrowserStack doesn't offer fails the build with no list to pick from,
# so check the names first and print the Android devices it has.
AVAILABLE=$(api https://api-cloud.browserstack.com/app-automate/devices.json |
  jq -c '[.[] | select(.os == "android") | "\(.device)-\(.os_version)"] | unique')
UNKNOWN=$(jq -rn --argjson want "$DEVICES" --argjson have "$AVAILABLE" '$want - $have | join(", ")')
if [ -n "$UNKNOWN" ]; then
  echo "run-maestro.sh: BrowserStack has no device $UNKNOWN. Android devices it has:" >&2
  jq -r '.[]' <<<"$AVAILABLE" >&2
  exit 1
fi

# BrowserStack wants every flow inside one parent folder of the zip. Execute paths
# and the config are relative to that folder.
WORK=$(mktemp -d)
BUILD_ID=
FINISHED=0

# Stops a build that hasn't finished, so a timeout, an error or a cancelled CI job
# doesn't leave it running on BrowserStack's devices. Short, because CI kills a
# cancelled job a few seconds after signalling it.
cleanup() {
  if [ -n "$BUILD_ID" ] && [ "$FINISHED" != 1 ]; then
    echo "Stopping BrowserStack build $BUILD_ID" >&2
    if MAX_TIME=10 api -X POST "https://api-cloud.browserstack.com/app-automate/maestro/builds/$BUILD_ID/stop" \
      -H "Content-Type: application/json" >/dev/null && [ -n "$BUILD_ID_FILE" ]; then
      rm -f "$BUILD_ID_FILE"
    fi
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
cp -R "$ROOT/example/.maestro" "$WORK/maestro"
(cd "$WORK" && zip -qr flows.zip maestro)

echo "Uploading $APP"
APP_URL=$(MAX_TIME=600 api -X POST "$API/app" -F "file=@$APP" | jq -er .app_url)
echo "Uploading the flows"
SUITE_URL=$(MAX_TIME=600 api -X POST "$API/test-suite" -F "file=@$WORK/flows.zip" | jq -er .test_suite_url)

BODY=$(jq -n \
  --arg app "$APP_URL" --arg suite "$SUITE_URL" --arg project "$PROJECT" \
  --argjson devices "$DEVICES" \
  '{app: $app, testSuite: $suite, project: $project, devices: $devices,
    execute: ["flows"], deviceLogs: "true"}')
BUILD_ID=$(api -X POST "$API/android/build" -H "Content-Type: application/json" -d "$BODY" | jq -er .build_id)
DASHBOARD="https://app-automate.browserstack.com/dashboard/v2/builds/$BUILD_ID"
if [ -n "$BUILD_ID_FILE" ]; then echo "$BUILD_ID" >"$BUILD_ID_FILE"; fi
echo "Build $BUILD_ID started on $(jq -r 'join(", ")' <<<"$DEVICES")"
echo "Dashboard: $DASHBOARD"

START=$SECONDS
while :; do
  LEFT=$(( TIMEOUT_SEC - (SECONDS - START) ))
  BUILD=$(MAX_TIME=$(( LEFT < 60 ? (LEFT > 5 ? LEFT : 5) : 60 )) api "$API/builds/$BUILD_ID")
  STATUS=$(jq -r .status <<<"$BUILD")
  case "$STATUS" in
    queued | running) ;;
    *) break ;;
  esac
  if (( SECONDS - START > TIMEOUT_SEC )); then
    echo "run-maestro.sh: build still $STATUS after ${TIMEOUT_SEC}s" >&2
    exit 1
  fi
  # In the background, so a signal runs the trap now instead of after the sleep.
  sleep 30 &
  wait $!
done
FINISHED=1
if [ -n "$BUILD_ID_FILE" ]; then rm -f "$BUILD_ID_FILE"; fi

# One line per device: name, OS version, session status and test counts.
REPORT=$(jq -r '.devices[] | . as $d | .sessions[] |
  "\($d.device) (Android \($d.os_version)): \(.status), \(.testcases.status.passed // 0) passed, \(.testcases.status.failed // 0) failed"' <<<"$BUILD")
echo "Build $STATUS"
echo "$REPORT"

# The build only counts the flows, so name the ones that didn't pass on each device.
if [ "$STATUS" != passed ]; then
  jq -r '.devices[] | . as $d | .sessions[] | "\(.id)\t\($d.device) (Android \($d.os_version))"' <<<"$BUILD" |
    while IFS=$'\t' read -r SESSION DEVICE; do
      echo "$DEVICE:"
      api "$API/builds/$BUILD_ID/sessions/$SESSION" |
        jq -r '[.. | objects | select(has("name") and has("status") and (.status | type) == "string")]
          | map("  \(.name): \(.status)") | unique | .[]' || echo "  (no details)"
    done
fi

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### BrowserStack Maestro: $STATUS"
    echo
    sed 's/^/- /' <<<"$REPORT"
    echo
    echo "[Open the build on BrowserStack]($DASHBOARD)"
  } >>"$GITHUB_STEP_SUMMARY"
fi

[ "$STATUS" = passed ]
