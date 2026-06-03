#!/usr/bin/env bash
# version-dev.sh — Convert VERSION into a dev build version tied to the current commit.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_FILE="$REPO_ROOT/VERSION"
BASE_VERSION_RE='^([0-9]+\.[0-9]+\.[0-9]+)(-dev-[0-9a-f]{8})?$'

[[ -f "$VERSION_FILE" ]] || { echo "ERROR: $VERSION_FILE not found" >&2; exit 1; }

current_version=$(tr -d '[:space:]' < "$VERSION_FILE")

if [[ ! "$current_version" =~ $BASE_VERSION_RE ]]; then
  echo "ERROR: VERSION '$current_version' is not valid (expected x.y.z or x.y.z-dev-hash8)" >&2
  exit 1
fi

base_version="${BASH_REMATCH[1]}"
head_hash=$(git -C "$REPO_ROOT" rev-parse --short=8 HEAD 2>/dev/null || true)

if [[ -z "$head_hash" || ! "$head_hash" =~ ^[0-9a-f]{8}$ ]]; then
  echo "ERROR: failed to resolve current HEAD short hash (expected 8 hex chars)" >&2
  exit 1
fi

dev_version="$base_version-dev-$head_hash"
printf '%s\n' "$dev_version" > "$VERSION_FILE"

bash "$REPO_ROOT/scripts/version-sync.sh"

echo "$dev_version"