#!/usr/bin/env bash
# Publish every skill under skills/ to the configured skillkit registry.
#
# Usage: scripts/publish-skills.sh [<skills-dir>]
#
# Environment:
#   SKILLKIT_REGISTRY  registry URL (the CLI default applies when unset)
#   SKILLKIT_TOKEN     publish token; publishing is skipped when it is empty
#   SKILLKIT_CLI       CLI entry point (default: cli/bin/skillkit.js)
#
# Each skills/<name>/ directory that contains a SKILL.md is published on its own;
# the manifest version in the skill is expected to match VERSION (see version.sh).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SKILLS_DIR="${1:-${SKILLS_DIR:-$REPO_ROOT/skills}}"
CLI="${SKILLKIT_CLI:-$REPO_ROOT/cli/bin/skillkit.js}"

if [[ ! -f "$CLI" ]]; then
  echo "ERROR: skillkit CLI not found at $CLI (build it first)" >&2
  exit 1
fi

if [[ ! -d "$SKILLS_DIR" ]]; then
  echo "No skills directory at $SKILLS_DIR — nothing to publish."
  exit 0
fi

if [[ -z "${SKILLKIT_TOKEN:-}" ]]; then
  echo "SKILLKIT_TOKEN is not set — skipping skill publishing." >&2
  exit 0
fi

published=0
failed=0

while IFS= read -r manifest; do
  skill_dir="$(dirname "$manifest")"
  name="$(sed -n 's/^name:[[:space:]]*//p' "$manifest" | head -n1 | tr -d '"')"
  version="$(grep -E '^[[:space:]]+version:' "$manifest" | head -n1 | awk '{print $2}' | tr -d '"')"
  echo "▶ publishing ${name:-$skill_dir}@${version:-unknown}"
  if node "$CLI" publish "$skill_dir"; then
    published=$((published + 1))
  else
    echo "✗ failed to publish $skill_dir" >&2
    failed=$((failed + 1))
  fi
done < <(find "$SKILLS_DIR" -mindepth 2 -maxdepth 3 -name SKILL.md | sort)

echo "Published $published skill(s); $failed failed."
[[ "$failed" -eq 0 ]]
