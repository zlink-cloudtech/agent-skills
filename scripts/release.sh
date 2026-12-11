#!/usr/bin/env bash
#
# One-command release: preflight -> bump -> CHANGELOG -> commit -> tag -> optional push.
#
# The version arithmetic and the manifest sync stay in scripts/version.sh; this
# script only orchestrates the git steps a developer would otherwise type by
# hand. It prints the plan first and asks for confirmation unless --yes is set.
#
# Usage: pnpm release [patch|minor|major|<x.y.z>] [--dry-run] [--yes] [--push]

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_SH="$REPO_ROOT/scripts/version.sh"
CHANGELOG_JS="$REPO_ROOT/scripts/changelog.mjs"
CHANGELOG_FILE="$REPO_ROOT/CHANGELOG.md"
NPMRC="$REPO_ROOT/.npmrc"
VERSION_FILE="$REPO_ROOT/VERSION"
TAG_PREFIX="v"
DEFAULT_MESSAGE="chore: release v%s"

SYNCED_FILES=(
  "VERSION"
  "package.json"
  "backend/package.json"
  "cli/package.json"
  "cli/src/index.ts"
  "skills.local/skillkit-update-protocol-guide/SKILL.md"
  "skills/skillkit-guide/SKILL.md"
  "charts/skills-registry/Chart.yaml"
)

usage() {
  cat <<'EOF'
Usage:
  pnpm release [patch|minor|major|<x.y.z>] [options]

Human-driven release in one step: verify the worktree, compute the next version
through scripts/version.sh, update CHANGELOG.md, commit and tag.

Options:
  --dry-run        Print the version, commit message and CHANGELOG entry only
  --yes, -y        Skip the interactive confirmation (required without a TTY)
  --push           Push the release commit and tag (git push --follow-tags)
  --no-changelog   Skip the CHANGELOG.md update
  --no-verify      Pass --no-verify to git commit (skips local hooks)
  -h, --help       Show this help

The default bump is patch. Nothing is pushed unless --push is passed.
EOF
}

die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

warn() {
  printf 'WARN: %s\n' "$*" >&2
}

version_lt() {
  local -a left right
  IFS='.' read -r -a left <<< "$1"
  IFS='.' read -r -a right <<< "$2"
  local index
  for index in 0 1 2; do
    if (( left[index] < right[index] )); then
      return 0
    fi
    if (( left[index] > right[index] )); then
      return 1
    fi
  done
  return 1
}

read_commit_template() {
  local template="$DEFAULT_MESSAGE"
  if [[ -f "$NPMRC" ]]; then
    template="$(sed -n 's/^[[:space:]]*message[[:space:]]*=[[:space:]]*//p' "$NPMRC" | head -n1)"
    template="${template%\"}"
    template="${template#\"}"
  fi
  printf '%s' "${template:-$DEFAULT_MESSAGE}"
}

rollback() {
  local reason="$1"
  printf 'ERROR: %s\n' "$reason" >&2
  printf 'Rolling back the local version bump (no commit or tag was created).\n' >&2
  git -C "$REPO_ROOT" reset -q || true
  local file
  for file in "${SYNCED_FILES[@]}"; do
    git -C "$REPO_ROOT" checkout -- "$file" 2>/dev/null || true
  done
  if [[ "$CHANGELOG_EXISTED" == "true" ]]; then
    git -C "$REPO_ROOT" checkout -- CHANGELOG.md 2>/dev/null || true
  else
    rm -f "$CHANGELOG_FILE"
  fi
  git -C "$REPO_ROOT" status --short >&2 || true
  exit 1
}

BUMP="patch"
DRY_RUN=false
ASSUME_YES=false
PUSH=false
WITH_CHANGELOG=true
NO_VERIFY=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    patch|minor|major)
      BUMP="$1"
      shift
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --yes|-y)
      ASSUME_YES=true
      shift
      ;;
    --push)
      PUSH=true
      shift
      ;;
    --no-changelog)
      WITH_CHANGELOG=false
      shift
      ;;
    --no-verify)
      NO_VERIFY=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      if [[ "$1" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
        BUMP="${1#v}"
        shift
      elif [[ "$1" =~ ^v?[0-9] ]]; then
        die "invalid release version '$1' (expected x.y.z)"
      else
        die "unknown argument '$1' (run with --help for usage)"
      fi
      ;;
  esac
done

# -- Preflight -----------------------------------------------------------------

[[ -f "$VERSION_SH" ]] || die "$VERSION_SH not found"
[[ -f "$CHANGELOG_JS" ]] || die "$CHANGELOG_JS not found"
command -v node >/dev/null 2>&1 || die "node is required"
command -v pnpm >/dev/null 2>&1 || die "pnpm is required (run this through 'pnpm release ...')"
git -C "$REPO_ROOT" rev-parse --git-dir >/dev/null 2>&1 || die "$REPO_ROOT is not a git repository"

BRANCH="$(git -C "$REPO_ROOT" symbolic-ref --short -q HEAD || true)"
[[ -n "$BRANCH" ]] || die "HEAD is detached; check out the branch you want to release from"

DIRTY="$(git -C "$REPO_ROOT" status --porcelain)"
if [[ -n "$DIRTY" ]]; then
  {
    printf 'ERROR: working tree is not clean; commit or stash these paths first:\n'
    printf '%s\n' "$DIRTY"
  } >&2
  exit 1
fi

CURRENT="$(sed -n 's/^VERSION=//p' "$VERSION_FILE" | head -n1)"
[[ -n "$CURRENT" ]] || die "VERSION file has no VERSION= entry"
CURRENT_BASE="${CURRENT%%-dev.*}"

NEXT="$(bash "$VERSION_SH" bump "$BUMP" --dry-run)" || die "failed to compute the next version from VERSION=$CURRENT"
[[ "$NEXT" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "computed version '$NEXT' is not a release version"

if [[ "$NEXT" == "$CURRENT_BASE" && "$CURRENT" != *-dev.* ]]; then
  die "version $NEXT is already the current release; bump to a new version instead"
fi

if version_lt "$NEXT" "$CURRENT_BASE"; then
  die "refusing to release $NEXT: it is lower than the current version $CURRENT_BASE"
fi

if git -C "$REPO_ROOT" rev-parse -q --verify "refs/tags/$TAG_PREFIX$NEXT" >/dev/null; then
  die "tag $TAG_PREFIX$NEXT already exists; delete the stale tag or release a different version"
fi

if git -C "$REPO_ROOT" remote get-url origin >/dev/null 2>&1; then
  set +e
  GIT_TERMINAL_PROMPT=0 git -C "$REPO_ROOT" ls-remote --exit-code --tags origin "refs/tags/$TAG_PREFIX$NEXT" >/dev/null 2>&1
  REMOTE_TAG_STATUS=$?
  set -e
  if [[ "$REMOTE_TAG_STATUS" -eq 0 ]]; then
    die "tag $TAG_PREFIX$NEXT already exists on origin; fetch and inspect before releasing"
  elif [[ "$REMOTE_TAG_STATUS" -ne 2 ]]; then
    warn "could not check origin for $TAG_PREFIX$NEXT (offline?); continuing"
  fi
fi

MESSAGE_TEMPLATE="$(read_commit_template)"
MESSAGE="${MESSAGE_TEMPLATE//%s/$NEXT}"
if printf '%s' "$MESSAGE" | grep -Eqi '\[(skip ci|ci skip|no ci|skip actions|actions skip)\]'; then
  die "the release commit message must not carry a skip marker: $MESSAGE"
fi

ENTRY=""
if $WITH_CHANGELOG; then
  ENTRY="$(cd "$REPO_ROOT" && node "$CHANGELOG_JS" --version "$NEXT" --print)" || die "failed to generate the CHANGELOG entry"
fi

# -- Plan ----------------------------------------------------------------------

printf '\n-- Release plan ------------------------------------\n'
printf '  branch:    %s\n' "$BRANCH"
printf '  version:   %s -> %s\n' "$CURRENT" "$NEXT"
printf '  commit:    %s\n' "$MESSAGE"
printf '  tag:       %s%s (annotated)\n' "$TAG_PREFIX" "$NEXT"
if $WITH_CHANGELOG; then
  printf '  changelog: CHANGELOG.md\n'
else
  printf '  changelog: skipped (--no-changelog)\n'
fi
if $PUSH; then
  printf '  push:      git push --follow-tags\n'
else
  printf '  push:      no (pass --push to publish)\n'
fi
if [[ "$BRANCH" != "main" ]]; then
  warn "releasing from branch '$BRANCH' (expected 'main')"
fi
printf '\n'
if [[ -n "$ENTRY" ]]; then
  printf '%s\n\n' "$ENTRY"
fi

if $DRY_RUN; then
  printf 'Dry run: nothing was written.\n'
  exit 0
fi

if ! $ASSUME_YES; then
  [[ -t 0 ]] || die "no interactive terminal; re-run with --yes to confirm non-interactively"
  if ! read -r -p "Create release $TAG_PREFIX$NEXT? [y/N] " ANSWER; then
    printf '\nAborted: no confirmation received.\n' >&2
    exit 1
  fi
  case "$ANSWER" in
    y|Y|yes|YES) ;;
    *)
      printf 'Aborted: release cancelled.\n' >&2
      exit 1
      ;;
  esac
fi

# -- Apply ---------------------------------------------------------------------

CHANGELOG_EXISTED=false
if [[ -f "$CHANGELOG_FILE" ]]; then
  CHANGELOG_EXISTED=true
fi

printf '==> Bumping to %s (pnpm version -> version.sh adopt)\n' "$NEXT"
if ! ( cd "$REPO_ROOT" && pnpm version "$NEXT" --no-git-tag-version ); then
  rollback "pnpm version failed; the release was not created"
fi

if ! ( cd "$REPO_ROOT" && bash "$VERSION_SH" check ); then
  rollback "version surfaces drifted after the bump"
fi

if $WITH_CHANGELOG; then
  printf '==> Updating CHANGELOG.md\n'
  if ! ( cd "$REPO_ROOT" && node "$CHANGELOG_JS" --version "$NEXT" --write ); then
    rollback "failed to update CHANGELOG.md"
  fi
  git -C "$REPO_ROOT" add -- CHANGELOG.md
fi

COMMIT_ARGS=(-m "$MESSAGE")
if $NO_VERIFY; then
  COMMIT_ARGS+=(--no-verify)
fi

printf '==> Committing release\n'
if ! git -C "$REPO_ROOT" commit "${COMMIT_ARGS[@]}"; then
  rollback "git commit failed; fix the reported problem and re-run"
fi

if ! git -C "$REPO_ROOT" tag -a "$TAG_PREFIX$NEXT" -m "$TAG_PREFIX$NEXT"; then
  printf 'ERROR: the release commit exists but tagging failed.\n' >&2
  printf '       Create it manually: git tag -a %s%s -m %s%s\n' "$TAG_PREFIX" "$NEXT" "$TAG_PREFIX" "$NEXT" >&2
  exit 1
fi

PUSHED=false
if $PUSH; then
  printf '==> Pushing commit and tag\n'
  if ! git -C "$REPO_ROOT" push --follow-tags; then
    printf 'ERROR: push failed; the local release commit and tag are intact.\n' >&2
    printf '       Retry with: git push -u origin %s --follow-tags\n' "$BRANCH" >&2
    exit 1
  fi
  PUSHED=true
fi

printf '\nRelease %s%s created.\n' "$TAG_PREFIX" "$NEXT"
printf '  commit: %s\n' "$(git -C "$REPO_ROOT" rev-parse --short HEAD)"
printf '  tag:    %s%s\n' "$TAG_PREFIX" "$NEXT"
if $PUSHED; then
  printf '  pushed: yes (git push --follow-tags)\n'
else
  printf '  pushed: no\n'
  printf '  next:   git push --follow-tags\n'
fi
