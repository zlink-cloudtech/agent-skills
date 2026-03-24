#!/usr/bin/env bash
# sync-version-to-tag.sh — Sync a package.json version to match a git tag, and commit if changed.
#
# Usage: scripts/sync-version-to-tag.sh <package-json-path> <tag>
#   package-json-path  Path to the package.json to update (e.g. backend/package.json)
#   tag                Full git tag (e.g. v1.0.0 or 1.0.0); leading "v" is stripped automatically
#
# Outputs (written to $GITHUB_OUTPUT when available):
#   version=<tag-version>
#
# If the package.json already matches the tag, no commit is made.

set -euo pipefail

PACKAGE_JSON="${1:?Usage: $0 <path/to/package.json> <tag>}"
RAW_TAG="${2:?Usage: $0 <path/to/package.json> <tag>}"
version="${RAW_TAG#v}"  # strip leading "v"

current=$(node -p "require('./$PACKAGE_JSON').version")

if [ "$current" != "$version" ]; then
  node -e "
    const fs = require('fs');
    const p = JSON.parse(fs.readFileSync('$PACKAGE_JSON', 'utf8'));
    p.version = '$version';
    fs.writeFileSync('$PACKAGE_JSON', JSON.stringify(p, null, 2) + '\n');
  "
  git config user.name  "github-actions[bot]"
  git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  git add "$PACKAGE_JSON"
  git commit -m "chore: sync version to $version [skip ci]"
  git push origin HEAD:main
  echo "Synced $PACKAGE_JSON: $current → $version"
else
  echo "$PACKAGE_JSON already at $version, no commit needed."
fi

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "version=$version" >> "$GITHUB_OUTPUT"
fi
