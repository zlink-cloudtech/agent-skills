#!/usr/bin/env bash
# bump-version.sh — Auto-increment the patch version in a package.json and commit it back.
#
# Usage: scripts/bump-version.sh <package-json-path>
#   package-json-path  Path to the package.json to bump (e.g. backend/package.json)
#
# Outputs (written to $GITHUB_OUTPUT when available):
#   version=<new-version>
#
# The commit message includes [skip ci] to prevent re-triggering CI.

set -euo pipefail

PACKAGE_JSON="${1:?Usage: $0 <path/to/package.json>}"

current=$(node -p "require('./$PACKAGE_JSON').version")
IFS='.' read -r major minor patch <<< "$current"
new_version="$major.$minor.$((patch + 1))"

node -e "
  const fs = require('fs');
  const p = JSON.parse(fs.readFileSync('$PACKAGE_JSON', 'utf8'));
  p.version = '$new_version';
  fs.writeFileSync('$PACKAGE_JSON', JSON.stringify(p, null, 2) + '\n');
"

git config user.name  "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add "$PACKAGE_JSON"
git commit -m "chore: bump version to $new_version [skip ci]"
git push

echo "Bumped $PACKAGE_JSON: $current → $new_version"

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "version=$new_version" >> "$GITHUB_OUTPUT"
fi
