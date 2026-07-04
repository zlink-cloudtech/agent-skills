#!/usr/bin/env bash
# check-versions.sh — Verify all package manifests match the root VERSION file.
#
# VERSION is the single source of truth.  This script checks that every
# manifest field is identical to the value in VERSION:
#   backend/package.json    version
#   cli/package.json        version
#   cli/src/index.ts        program.version()
#   template cli-index.ts   program.version()
#   skills.local SKILL.md   frontmatter version
#   Chart.yaml              version
#   Chart.yaml              appVersion
#
# Usage:
#   scripts/check-versions.sh
#
# Exit codes:
#   0 — all versions consistent with VERSION
#   1 — one or more mismatches found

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

# ── Read source of truth ───────────────────────────────────────────────────────

[[ -f "$VERSION_FILE" ]] || { echo "✗ VERSION file not found at $VERSION_FILE" >&2; exit 1; }

source_version=$(tr -d '[:space:]' < "$VERSION_FILE")

if [[ ! "$source_version" =~ $VERSION_RE ]]; then
  echo "✗ VERSION: '$source_version' is not valid version (expected x.y.z or x.y.z-dev-hash8)" >&2
  exit 1
fi

echo "── Source ─────────────────────────────────────────"
echo "✓ VERSION: $source_version"
echo ""

# ── Helpers ────────────────────────────────────────────────────────────────────

errors=0

check() {
  local label="$1" value="$2"
  if [[ "$value" == "$source_version" ]]; then
    echo "✓ $label: $value"
  else
    echo "✗ $label: $value  (expected $source_version)" >&2
    ((errors++))
  fi
}

read_json_version() { node -p "JSON.parse(require('fs').readFileSync('$1','utf8')).version"; }
read_yaml_field()   { grep "^${2}:" "$1" | awk '{print $2}' | tr -d '"'; }
read_cli_src_version() { grep '\.version("' "$1" | sed 's/.*\.version("\([^"]*\)").*/\1/'; }

# ── Consistency checks ─────────────────────────────────────────────────────────

echo "── Consistency checks ────────────────────────────"
check "backend/package.json"     "$(read_json_version "$BACKEND_PKG")"
check "cli/package.json"         "$(read_json_version "$CLI_PKG")"
check "cli/src/index.ts version" "$(read_cli_src_version "$CLI_INDEX")"
check "template cli-index.ts version" "$(read_cli_src_version "$TEMPLATE_CLI_INDEX")"
check "skills.local SKILL.md version" "$(read_yaml_field   "$LOCAL_SKILL_MANIFEST" version)"
check "Chart.yaml version"       "$(read_yaml_field   "$CHART_YAML" version)"
check "Chart.yaml appVersion"    "$(read_yaml_field   "$CHART_YAML" appVersion)"
echo ""

# ── Summary ───────────────────────────────────────────────────────────────────

if [[ "$errors" -eq 0 ]]; then
  echo "All version checks passed."
  exit 0
else
  echo "$errors version check(s) failed." >&2
  exit 1
fi
