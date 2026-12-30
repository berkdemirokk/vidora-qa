#!/bin/bash
set -euo pipefail
flow="$1"
mkdir -p "shots/$flow"
maestro --device "$UDID" test --test-output-dir "$GITHUB_WORKSPACE/shots/$flow" \
  --debug-output "$RUNNER_TEMP/vid-debug-$flow" \
  -e SKY_ID="${SKY_ID:-unset}" -e EMBER_ID="${EMBER_ID:-unset}" "tools/ios-studio/$flow.yaml" < /dev/null
