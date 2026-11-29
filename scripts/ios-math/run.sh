#!/bin/bash
# Compiles the Foundation-only Swift files in ios/Helpers with their tests and runs them.
set -euo pipefail
cd "$(dirname "$0")/../.."
out="${TMPDIR:-/tmp}/rnblur-ios-math"
# QuartzCore is linked so the private filter lookup finds its class.
xcrun swiftc -swift-version 5 -parse-as-library -O -framework QuartzCore \
  ios/Helpers/LiquidGlassRules.swift \
  ios/Helpers/PrivateApiSupport.swift \
  ios/Helpers/ProgressiveBandLayout.swift \
  scripts/ios-math/Tests.swift \
  -o "$out"
"$out"
