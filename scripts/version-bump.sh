#!/usr/bin/env bash
# version-bump.sh — Bump the root VERSION file, sync all manifests, then
#                   commit, tag, and push as a single atomic operation.
#
# VERSION is the single source of truth.  All package manifests
# (backend/package.json, cli/package.json, Chart.yaml version + appVersion)
# are kept in sync via version-sync.sh.
#
# Usage:
#   scripts/version-bump.sh [patch|minor|major|<version>] [--patch|--minor|--major] [--preview] [--local-commit] [--push-ref <branch>] [--no-commit]
#
#   patch|minor|major   Semver bump type (default: patch)
#   <version>           Explicit target version, e.g. 1.0.0 or v1.0.0 (skip bump calculation)
#   --patch|--minor|--major
#                       Flag-style bump selection for local pnpm passthrough usage.
#   --preview           Print the computed release version without mutating files
#                       or performing any git operations.
#   --local-commit      Require a clean worktree, then update VERSION + manifests
#                       and create a local commit tagged as a CI bump.
#   --push-ref <branch> Branch ref to push to (default: main).
#                       Required in CI when HEAD is detached.
#   --no-commit         Update VERSION + manifests only; print new version to
#                       stdout.  No git operations are performed.
#
# GitHub Actions outputs:
#   version=<new-version>
#
# The commit message contains [skip ci] to prevent the version-bump commit
# from re-triggering the same workflow.
#
# The tag (v<version>) is pushed with --follow-tags.  When the checkout uses
# a PAT (secrets.GH_PAT), the tag push will trigger the publish workflows
# (Docker, NPM, Helm) automatically.  With only GITHUB_TOKEN the tag is still
# created and pushed, but GitHub will not re-trigger other workflows —
# publish can then be triggered by manually re-pushing the tag.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_FILE="$REPO_ROOT/VERSION"

BUMP_TYPE="patch"
EXPLICIT_VERSION=""
PUSH_REF="main"
NO_COMMIT=false
PREVIEW_ONLY=false
LOCAL_COMMIT=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    patch|minor|major) BUMP_TYPE="$1"; shift ;;
    --patch) BUMP_TYPE="patch"; shift ;;
    --minor) BUMP_TYPE="minor"; shift ;;
    --major) BUMP_TYPE="major"; shift ;;
    --preview) PREVIEW_ONLY=true; shift ;;
    --local-commit) LOCAL_COMMIT=true; shift ;;
    --push-ref)  PUSH_REF="${2:?--push-ref requires a value}"; shift 2 ;;
    --no-commit) NO_COMMIT=true; shift ;;
    *)
      if [[ "$1" =~ ^v?([0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
        EXPLICIT_VERSION="${BASH_REMATCH[1]}"
        shift
      else
        echo "Unknown option: $1" >&2; exit 1
      fi
      ;;
  esac
done

if [[ "$LOCAL_COMMIT" == "true" && "$NO_COMMIT" == "true" ]]; then
  echo "ERROR: --local-commit and --no-commit cannot be used together" >&2
  exit 1
fi

[[ -f "$VERSION_FILE" ]] || { echo "ERROR: $VERSION_FILE not found" >&2; exit 1; }

current=$(tr -d '[:space:]' < "$VERSION_FILE")
if [[ "$current" =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)(-dev-[0-9a-f]{8})?$ ]]; then
  major="${BASH_REMATCH[1]}"
  minor="${BASH_REMATCH[2]}"
  patch="${BASH_REMATCH[3]}"
  base_version="$major.$minor.$patch"
else
  echo "ERROR: VERSION must be x.y.z or x.y.z-dev-hash8, got: $current" >&2
  exit 1
fi

if [[ -n "$EXPLICIT_VERSION" ]]; then
  new_version="$EXPLICIT_VERSION"
else
  case "$BUMP_TYPE" in
    patch) new_version="$major.$minor.$((patch + 1))" ;;
    minor) new_version="$major.$((minor + 1)).0" ;;
    major) new_version="$((major + 1)).0.0" ;;
  esac
fi

if [[ "$PREVIEW_ONLY" == "true" ]]; then
  echo "$new_version"
  exit 0
fi

if [[ "$LOCAL_COMMIT" == "true" ]]; then
  if [[ -n "$(git -C "$REPO_ROOT" status --short)" ]]; then
    echo "ERROR: version bump requires a clean worktree before running --local-commit" >&2
    exit 1
  fi
fi

# ── Update VERSION + sync all manifests ──────────────────────────────────────

echo "$new_version" > "$VERSION_FILE"
bash "$REPO_ROOT/scripts/version-sync.sh"

if [[ "$NO_COMMIT" == "true" ]]; then
  echo "$new_version"
  exit 0
fi

if [[ "$LOCAL_COMMIT" == "true" ]]; then
  git -C "$REPO_ROOT" add \
    "$VERSION_FILE" \
    "$REPO_ROOT/backend/package.json" \
    "$REPO_ROOT/cli/package.json" \
    "$REPO_ROOT/cli/src/index.ts" \
    "$REPO_ROOT/skills/zlink-cloudtech/node-cli-playbook/assets/templates/cli-index.ts" \
    "$REPO_ROOT/skills.local/skillkit-update-protocol-guide/SKILL.md" \
    "$REPO_ROOT/charts/skills-registry/Chart.yaml"

  git -C "$REPO_ROOT" commit -m "ci: bump version to $new_version"
  echo "Committed: $current → $new_version"
  exit 0
fi

# ── Commit + tag + push ───────────────────────────────────────────────────────

git config user.name  "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

git add \
  "$VERSION_FILE" \
  "$REPO_ROOT/backend/package.json" \
  "$REPO_ROOT/cli/package.json" \
  "$REPO_ROOT/cli/src/index.ts" \
  "$REPO_ROOT/skills/zlink-cloudtech/node-cli-playbook/assets/templates/cli-index.ts" \
  "$REPO_ROOT/skills.local/skillkit-update-protocol-guide/SKILL.md" \
  "$REPO_ROOT/charts/skills-registry/Chart.yaml"

git commit -m "chore: release $new_version [skip ci]"
git tag -a "v${new_version}" -m "Release v${new_version}"
git push origin "HEAD:${PUSH_REF}" --follow-tags

echo "Released: $current → $new_version"

if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  echo "version=$new_version" >> "$GITHUB_OUTPUT"
fi
