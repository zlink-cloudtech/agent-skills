#!/usr/bin/env bash
# version-sync.sh — Propagate the root VERSION file to all package manifests.
#
# Reads the root VERSION file and writes the version string to:
#   backend/package.json                    (version)
#   cli/package.json                        (version)
#   cli/src/index.ts                        (program.version())
#   skills/.../templates/cli-index.ts       (template program.version())
#   skills.local/.../SKILL.md               (frontmatter version)
#   charts/skills-registry/Chart.yaml       (version + appVersion)
#
# Does NOT commit. Called automatically by version-bump.sh, or run manually
# after editing VERSION directly.
#
# Usage:
#   scripts/version-sync.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

VERSION_FILE="$REPO_ROOT/VERSION"
BACKEND_PKG="$REPO_ROOT/backend/package.json"
CLI_PKG="$REPO_ROOT/cli/package.json"
CLI_INDEX="$REPO_ROOT/cli/src/index.ts"
TEMPLATE_CLI_INDEX="$REPO_ROOT/skills/zlink-cloudtech/node-cli-playbook/assets/templates/cli-index.ts"
LOCAL_SKILL_MANIFEST="$REPO_ROOT/skills.local/skillkit-update-protocol-guide/SKILL.md"
CHART_YAML="$REPO_ROOT/charts/skills-registry/Chart.yaml"
VERSION_RE='^[0-9]+\.[0-9]+\.[0-9]+(-dev-[0-9a-f]{8})?$'

[[ -f "$VERSION_FILE" ]] || { echo "ERROR: $VERSION_FILE not found" >&2; exit 1; }

version=$(tr -d '[:space:]' < "$VERSION_FILE")

[[ "$version" =~ $VERSION_RE ]] || {
  echo "ERROR: VERSION '$version' is not valid version (expected x.y.z or x.y.z-dev-hash8)" >&2
  exit 1
}

# ── JSON package files ────────────────────────────────────────────────────────

node -e "
  const fs = require('fs');
  for (const f of ['$BACKEND_PKG', '$CLI_PKG']) {
    const p = JSON.parse(fs.readFileSync(f, 'utf8'));
    p.version = '$version';
    fs.writeFileSync(f, JSON.stringify(p, null, 2) + '\n');
  }
"

# ── Chart.yaml: both version and appVersion track VERSION ────────────────────
# chart.version  = app version (changes on every release)
# chart.appVersion = app version (semantic meaning: which app version this chart deploys)

sed -i "s/^version: .*/version: $version/" "$CHART_YAML"
sed -i "s/^appVersion: .*/appVersion: \"$version\"/" "$CHART_YAML"

# ── CLI source: program.version("x.y.z") in index.ts ─────────────────────────

sed -i "s/\.version(\"[^\"]*\")/.version(\"$version\")/" "$CLI_INDEX"
sed -i "s/\.version(\"[^\"]*\")/.version(\"$version\")/" "$TEMPLATE_CLI_INDEX"

# ── Local skill frontmatter: version: x.y.z ──────────────────────────────────

sed -i "s/^version: .*/version: $version/" "$LOCAL_SKILL_MANIFEST"

echo "Synced all manifests → $version" >&2
