#!/usr/bin/env bash

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_FILE="$REPO_ROOT/VERSION"
ROOT_PKG="$REPO_ROOT/package.json"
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
  scripts/version.sh adopt
  scripts/version.sh bump [patch|minor|major|<version>] [--patch|--minor|--major] [--dry-run] [--no-commit]
  scripts/version.sh sync
  scripts/version.sh check
  scripts/version.sh verify-tag <tag>

Tagging a release is a human action. Run `pnpm release <major|minor|patch>`
on a clean worktree: it bumps package.json, the `version` lifecycle hook runs
`scripts/version.sh adopt` to propagate the number, updates CHANGELOG.md, then
commits and tags `vX.Y.Z` (pass `--push` to publish, or `--dry-run` to preview).
`pnpm version <major|minor|patch>` remains the raw pnpm-only bump.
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
    echo "ERROR: VERSION '$CURRENT_VERSION' is not valid version (expected x.y.z or x.y.z-dev.<build>-hash8)" >&2
    exit 1
  fi
}

write_state() {
  local version="$1"
  local build_num="$2"
  printf 'VERSION=%s\nBUILD_NUM=%s\n' "$version" "$build_num" > "$VERSION_FILE"
}

read_root_pkg_version() {
  node -p "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).version" "$ROOT_PKG"
}

sync_manifests() {
  read_state
  local version="$CURRENT_VERSION"

  SYNC_VERSION="$version" \
  SYNC_PKGS="$ROOT_PKG:$BACKEND_PKG:$CLI_PKG" \
  node -e '
    const fs = require("fs");
    const version = process.env.SYNC_VERSION;
    for (const f of process.env.SYNC_PKGS.split(":")) {
      const pkg = JSON.parse(fs.readFileSync(f, "utf8"));
      pkg.version = version;
      fs.writeFileSync(f, JSON.stringify(pkg, null, 2) + "\n");
    }
  '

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

  read_json_version() { node -p "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).version" "$1"; }
  read_yaml_field() {
    grep -E "^[[:space:]]*${2}:" "$1" | head -n 1 | awk '{print $2}' | tr -d '"'
  }
  read_cli_src_version() { grep '\.version("' "$1" | sed 's/.*\.version("\([^"]*\)").*/\1/'; }

  echo "── Source ─────────────────────────────────────────"
  echo "✓ VERSION: $source_version"
  echo "✓ BUILD_NUM: $BUILD_NUM"
  echo ""
  echo "── Consistency checks ────────────────────────────"
  check "package.json" "$(read_json_version "$ROOT_PKG")"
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

# Verify that a release tag matches the version recorded in the checked-out tree.
# Publishing must never infer a version: the tag and the tree have to agree.
cmd_verify_tag() {
  local raw_tag="${1:-}"
  [[ -n "$raw_tag" ]] || {
    echo "ERROR: verify-tag requires a tag argument (e.g. v1.2.3)" >&2
    exit 1
  }

  local tag_version="${raw_tag#v}"
  if [[ ! "$tag_version" =~ $RELEASE_RE ]]; then
    echo "ERROR: tag '$raw_tag' is not a release tag; expected vX.Y.Z" >&2
    exit 1
  fi

  read_state

  if [[ "$CURRENT_KIND" != "release" ]]; then
    echo "ERROR: VERSION '$CURRENT_VERSION' is a dev version; only release versions are publishable" >&2
    exit 1
  fi

  if [[ "$CURRENT_VERSION" != "$tag_version" ]]; then
    echo "ERROR: tag/version mismatch: tag '$raw_tag' expects VERSION=$tag_version but the tree has VERSION=$CURRENT_VERSION" >&2
    echo "       Re-tag the commit whose VERSION matches, or bump with 'pnpm version <major|minor|patch>'." >&2
    exit 1
  fi

  echo "✓ tag $raw_tag matches VERSION $CURRENT_VERSION"
  echo ""
  check_manifests
}

# Called by the root `version` lifecycle hook during `pnpm version <bump>`.
# pnpm has already written the new number into the root package.json, so this
# adopts it as the source of truth, syncs every manifest and stages the result
# so pnpm includes it in the release commit it is about to create.
cmd_adopt() {
  local new_version
  new_version="$(read_root_pkg_version)"

  if [[ ! "$new_version" =~ $RELEASE_RE ]]; then
    echo "ERROR: package.json version '$new_version' is not a release version (expected x.y.z)" >&2
    exit 1
  fi

  read_state
  write_state "$new_version" "$((BUILD_NUM + 1))"
  sync_manifests

  git -C "$REPO_ROOT" add \
    "$VERSION_FILE" \
    "$ROOT_PKG" \
    "$BACKEND_PKG" \
    "$CLI_PKG" \
    "$CLI_INDEX" \
    "$LOCAL_SKILL_MANIFEST" \
    "$GUIDE_SKILL_MANIFEST" \
    "$CHART_YAML"

  echo "Adopted version $new_version into VERSION and all manifests" >&2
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

# Compute and write a version without touching git. Creating the release
# commit and tag is reserved for `pnpm version`, which a human runs.
cmd_bump() {
  local bump_type="patch"
  local explicit_version=""
  local dry_run=false

  while [[ $# -gt 0 ]]; do
    case "$1" in
      patch|minor|major) bump_type="$1"; shift ;;
      --patch) bump_type="patch"; shift ;;
      --minor) bump_type="minor"; shift ;;
      --major) bump_type="major"; shift ;;
      --dry-run) dry_run=true; shift ;;
      --no-commit) shift ;;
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

  write_state "$new_version" "$BUILD_NUM"
  sync_manifests
  echo "$new_version"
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
    adopt) cmd_adopt "$@" ;;
    bump) cmd_bump "$@" ;;
    sync) sync_manifests ;;
    check) check_manifests ;;
    verify-tag) cmd_verify_tag "$@" ;;
    *)
      usage
      exit 1
      ;;
  esac
}

main "$@"
