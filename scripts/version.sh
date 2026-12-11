#!/usr/bin/env bash

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_FILE="$REPO_ROOT/VERSION"
BACKEND_PKG="$REPO_ROOT/backend/package.json"
CLI_PKG="$REPO_ROOT/cli/package.json"
CLI_INDEX="$REPO_ROOT/cli/src/index.ts"
LOCAL_SKILL_MANIFEST="$REPO_ROOT/skills.local/skillkit-update-protocol-guide/SKILL.md"
GUIDE_SKILL_MANIFEST="$REPO_ROOT/skills/skillkit-guide/SKILL.md"
CHART_YAML="$REPO_ROOT/charts/skills-registry/Chart.yaml"
RELEASE_RE='^[0-9]+\.[0-9]+\.[0-9]+$'
DEV_RE='^[0-9]+\.[0-9]+\.[0-9]+-dev\.([0-9]+)-([0-9a-f]{8})$'

usage() {
  cat <<'EOF' >&2
Usage:
  scripts/version.sh dev
  scripts/version.sh bump [patch|minor|major|<version>] [--patch|--minor|--major] [--dry-run] [--local-commit] [--push-ref <branch>] [--no-commit]

--local-commit writes the release commit and creates the annotated tag v<version>,
but never pushes. Push it with `git push --follow-tags` to trigger the release
pipeline.
  scripts/version.sh sync
  scripts/version.sh check
EOF
}

require_version_file() {
  [[ -f "$VERSION_FILE" ]] || {
    echo "ERROR: $VERSION_FILE not found" >&2
    exit 1
  }
}

read_state() {
  require_version_file

  local raw version_line build_line
  raw="$(cat "$VERSION_FILE")"
  version_line="$(printf '%s\n' "$raw" | sed -n 's/^VERSION=//p' | head -n1)"
  build_line="$(printf '%s\n' "$raw" | sed -n 's/^BUILD_NUM=//p' | head -n1)"

  if [[ -n "$version_line" && -n "$build_line" ]]; then
    CURRENT_VERSION="$version_line"
    BUILD_NUM="$build_line"
  elif [[ "$raw" =~ ^([0-9]+\.[0-9]+\.[0-9]+)(-dev\.([0-9]+)-([0-9a-f]{8})|-dev-([0-9a-f]{8}))?$ ]]; then
    CURRENT_VERSION="${BASH_REMATCH[0]}"
    if [[ -n "${BASH_REMATCH[3]:-}" ]]; then
      BUILD_NUM="${BASH_REMATCH[3]}"
    else
      BUILD_NUM="0"
    fi
  else
    echo "ERROR: VERSION file is invalid; expected VERSION=<x.y.z|x.y.z-dev.<build>-<hash8>> and BUILD_NUM=<int>" >&2
    exit 1
  fi

  [[ "$BUILD_NUM" =~ ^[0-9]+$ ]] || {
    echo "ERROR: BUILD_NUM '$BUILD_NUM' is not a non-negative integer" >&2
    exit 1
  }

  if [[ "$CURRENT_VERSION" =~ $RELEASE_RE ]]; then
    BASE_VERSION="$CURRENT_VERSION"
    CURRENT_KIND="release"
  elif [[ "$CURRENT_VERSION" =~ $DEV_RE ]]; then
    BASE_VERSION="${CURRENT_VERSION%%-dev.*}"
    CURRENT_KIND="dev"
  else
    echo "ERROR: VERSION '$CURRENT_VERSION' is not valid version (expected x.y.z or x.y.z-dev.<build>-<hash8>)" >&2
    exit 1
  fi
}

write_state() {
  local version="$1"
  local build_num="$2"
  printf 'VERSION=%s\nBUILD_NUM=%s\n' "$version" "$build_num" > "$VERSION_FILE"
}

sync_manifests() {
  read_state
  local version="$CURRENT_VERSION"

  node -e "
    const fs = require('fs');
    for (const f of ['$BACKEND_PKG', '$CLI_PKG']) {
      const pkg = JSON.parse(fs.readFileSync(f, 'utf8'));
      pkg.version = '$version';
      fs.writeFileSync(f, JSON.stringify(pkg, null, 2) + '\n');
    }
  "

  SYNC_VERSION="$version" \
  SYNC_CHART="$CHART_YAML" \
  SYNC_CLI_INDEX="$CLI_INDEX" \
  SYNC_LOCAL_SKILL_MANIFEST="$LOCAL_SKILL_MANIFEST" \
  SYNC_GUIDE_SKILL_MANIFEST="$GUIDE_SKILL_MANIFEST" \
  node -e '
    const fs = require("fs");
    const version = process.env.SYNC_VERSION;
    const replace = (file, pattern, replacement, label) => {
      const source = fs.readFileSync(file, "utf8");
      if (!pattern.test(source)) {
        console.error(`ERROR: cannot find ${label} in ${file}`);
        process.exit(1);
      }
      fs.writeFileSync(file, source.replace(pattern, replacement));
    };
    replace(process.env.SYNC_CHART, /^version: .*$/m, `version: ${version}`, "Chart version");
    replace(process.env.SYNC_CHART, /^appVersion: .*$/m, `appVersion: "${version}"`, "Chart appVersion");
    replace(process.env.SYNC_CLI_INDEX, /\.version\("[^"]*"\)/, `.version("${version}")`, "CLI version");
    replace(
      process.env.SYNC_LOCAL_SKILL_MANIFEST,
      /^([ \t]+)version:\s*.*$/m,
      (_match, indent) => `${indent}version: ${version}`,
      "skills.local metadata.version",
    );
    replace(
      process.env.SYNC_GUIDE_SKILL_MANIFEST,
      /^([ \t]+)version:\s*.*$/m,
      (_match, indent) => `${indent}version: ${version}`,
      "skills/skillkit-guide metadata.version",
    );
  ' 

  echo "Synced all manifests → $version" >&2
}

check_manifests() {
  read_state
  local source_version="$CURRENT_VERSION"
  local errors=0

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
  read_yaml_field() {
    grep -E "^[[:space:]]*${2}:" "$1" | head -n 1 | awk '{print $2}' | tr -d '"'
  }
  read_cli_src_version() { grep '\.version("' "$1" | sed 's/.*\.version("\([^"]*\)").*/\1/'; }

  echo "── Source ─────────────────────────────────────────"
  echo "✓ VERSION: $source_version"
  echo "✓ BUILD_NUM: $BUILD_NUM"
  echo ""
  echo "── Consistency checks ────────────────────────────"
  check "backend/package.json" "$(read_json_version "$BACKEND_PKG")"
  check "cli/package.json" "$(read_json_version "$CLI_PKG")"
  check "cli/src/index.ts version" "$(read_cli_src_version "$CLI_INDEX")"
  check "skills.local SKILL.md version" "$(read_yaml_field "$LOCAL_SKILL_MANIFEST" version)"
  check "skills/skillkit-guide SKILL.md version" "$(read_yaml_field "$GUIDE_SKILL_MANIFEST" version)"
  check "Chart.yaml version" "$(read_yaml_field "$CHART_YAML" version)"
  check "Chart.yaml appVersion" "$(read_yaml_field "$CHART_YAML" appVersion)"
  echo ""

  if [[ "$errors" -eq 0 ]]; then
    echo "All version checks passed."
    exit 0
  fi

  echo "$errors version check(s) failed." >&2
  exit 1
}

compute_bump_version() {
  local bump_type="$1"
  local major minor patch
  IFS='.' read -r major minor patch <<< "$BASE_VERSION"

  case "$bump_type" in
    patch) printf '%s\n' "$major.$minor.$((patch + 1))" ;;
    minor) printf '%s\n' "$major.$((minor + 1)).0" ;;
    major) printf '%s\n' "$((major + 1)).0.0" ;;
    *)
      echo "ERROR: unsupported bump type '$bump_type'" >&2
      exit 1
      ;;
  esac
}

cmd_dev() {
  read_state
  local head_hash
  head_hash="$(git -C "$REPO_ROOT" rev-parse --short=8 HEAD 2>/dev/null || true)"
  [[ -n "$head_hash" && "$head_hash" =~ ^[0-9a-f]{8}$ ]] || {
    echo "ERROR: failed to resolve current HEAD short hash (expected 8 hex chars)" >&2
    exit 1
  }

  local dev_version="$BASE_VERSION-dev.$BUILD_NUM-$head_hash"
  write_state "$dev_version" "$BUILD_NUM"
  sync_manifests
  echo "$dev_version"
}

cmd_bump() {
  local bump_type="patch"
  local explicit_version=""
  local push_ref="main"
  local no_commit=false
  local dry_run=false
  local local_commit=false

  while [[ $# -gt 0 ]]; do
    case "$1" in
      patch|minor|major) bump_type="$1"; shift ;;
      --patch) bump_type="patch"; shift ;;
      --minor) bump_type="minor"; shift ;;
      --major) bump_type="major"; shift ;;
      --dry-run) dry_run=true; shift ;;
      --local-commit) local_commit=true; shift ;;
      --push-ref) push_ref="${2:?--push-ref requires a value}"; shift 2 ;;
      --no-commit) no_commit=true; shift ;;
      *)
        if [[ "$1" =~ ^v?([0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
          explicit_version="${BASH_REMATCH[1]}"
          shift
        else
          echo "Unknown option: $1" >&2
          exit 1
        fi
        ;;
    esac
  done

  if [[ "$local_commit" == "true" && "$no_commit" == "true" ]]; then
    echo "ERROR: --local-commit and --no-commit cannot be used together" >&2
    exit 1
  fi

  read_state

  local new_version
  if [[ -n "$explicit_version" ]]; then
    new_version="$explicit_version"
  else
    new_version="$(compute_bump_version "$bump_type")"
  fi

  if [[ "$dry_run" == "true" ]]; then
    echo "$new_version"
    exit 0
  fi

  if [[ "$local_commit" == "true" ]]; then
    if [[ -n "$(git -C "$REPO_ROOT" status --short)" ]]; then
      echo "ERROR: version bump requires a clean worktree before running --local-commit" >&2
      exit 1
    fi
  fi

  # Both the local and the CI path create the tag; refuse to start when it exists so
  # a failed run never leaves the worktree half-updated.
  if [[ "$no_commit" != "true" ]]; then
    if git -C "$REPO_ROOT" rev-parse -q --verify "refs/tags/v${new_version}" > /dev/null 2>&1; then
      echo "ERROR: tag v${new_version} already exists" >&2
      exit 1
    fi
  fi

  local next_build_num="$BUILD_NUM"
  if [[ "$local_commit" == "true" || "$no_commit" != "true" ]]; then
    next_build_num="$((BUILD_NUM + 1))"
  fi

  write_state "$new_version" "$next_build_num"
  sync_manifests

  if [[ "$no_commit" == "true" ]]; then
    echo "$new_version"
    exit 0
  fi

  if [[ "$local_commit" == "true" ]]; then
    git -C "$REPO_ROOT" add \
      "$VERSION_FILE" \
      "$BACKEND_PKG" \
      "$CLI_PKG" \
      "$CLI_INDEX" \
      "$LOCAL_SKILL_MANIFEST" \
      "$GUIDE_SKILL_MANIFEST" \
      "$CHART_YAML"

    git -C "$REPO_ROOT" commit -m "chore: release $new_version [skip ci]"
    git -C "$REPO_ROOT" tag -a "v${new_version}" -m "Release v${new_version}"
    echo "Committed: $CURRENT_VERSION → $new_version (tag v${new_version})"
    exit 0
  fi

  git -C "$REPO_ROOT" config user.name "github-actions[bot]"
  git -C "$REPO_ROOT" config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  git -C "$REPO_ROOT" add \
    "$VERSION_FILE" \
    "$BACKEND_PKG" \
    "$CLI_PKG" \
    "$CLI_INDEX" \
    "$LOCAL_SKILL_MANIFEST" \
    "$GUIDE_SKILL_MANIFEST" \
    "$CHART_YAML"
  git -C "$REPO_ROOT" commit -m "chore: release $new_version [skip ci]"
  git -C "$REPO_ROOT" tag -a "v${new_version}" -m "Release v${new_version}"
  git -C "$REPO_ROOT" push origin "HEAD:${push_ref}" --follow-tags

  echo "Released: $CURRENT_VERSION → $new_version"

  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
    echo "version=$new_version" >> "$GITHUB_OUTPUT"
  fi
}

main() {
  local subcommand="${1:-}"
  [[ -n "$subcommand" ]] || {
    usage
    exit 1
  }
  shift

  case "$subcommand" in
    dev) cmd_dev "$@" ;;
    bump) cmd_bump "$@" ;;
    sync) sync_manifests ;;
    check) check_manifests ;;
    *)
      usage
      exit 1
      ;;
  esac
}

main "$@"
