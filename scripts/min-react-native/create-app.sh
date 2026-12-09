#!/usr/bin/env bash
# Creates a bare app on the oldest React Native that package.json's peer range allows, with the packed library installed.
# Usage: scripts/min-react-native/create-app.sh <app directory>
set -euo pipefail

app_dir="${1:?Usage: create-app.sh <app directory>}"
cli_version=20.2.0
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"

cd "$root"
range="$(node -p "require('./package.json').peerDependencies['react-native']")"
floor="${range#>=}"
if ! [[ "$floor" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "The react-native peer range '$range' is not like '>=1.2.3'." >&2
  exit 1
fi
# The newest patch of that minor. Before 0.80.3 a clean Android build fails with any library that has generated code.
rn_version="$(npm view "react-native@~$floor" version --json | node -p "[].concat(JSON.parse(require('fs').readFileSync(0))).pop()")"

pack_dir="$(mktemp -d)"
yarn prepare
npm pack --ignore-scripts --pack-destination "$pack_dir"

mkdir -p "$(dirname "$app_dir")"
cd "$(dirname "$app_dir")"
npx --yes "@react-native-community/cli@$cli_version" init "$(basename "$app_dir")" \
  --version "$rn_version" --skip-install --skip-git-init --install-pods false
cd "$(basename "$app_dir")"
npm install --no-audit --no-fund
npm install --no-audit --no-fund "$pack_dir"/*.tgz
cp "$here/App.tsx" App.tsx

installed="$(node -p "require('react-native/package.json').version")"
if [ "$installed" != "$rn_version" ]; then
  echo "The app has React Native $installed instead of $rn_version." >&2
  exit 1
fi
echo "Created an app on React Native $rn_version."
