#!/usr/bin/env python3
"""Basic metadata gate for SKILL.md frontmatter.

Usage:
    check_metadata.py <path-to-SKILL.md-or-skill-dir>

This script performs lightweight, deterministic checks for required frontmatter
fields and prints explicit missing items plus optional suggestions.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path


REQUIRED_FIELDS = {
    "name": "plain skill slug, not organization/name",
    "description": "trigger conditions only",
    "organization": "owning namespace or organization",
    "author": "author or maintainer attribution",
    "version": "semver for the skill release",
    "license": "license string required by the manifest",
}

SUGGESTIONS = {
    "name": "name: my-skill",
    "description": "description: Use when ...",
    "organization": "organization: my-org",
    "author": "author: maintainer-name",
    "version": 'version: "1.0.0"',
    "license": "license: MIT",
}

NAME_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
ORG_RE = re.compile(r"^[a-z0-9_-]+$")
SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$")


def resolve_skill_md(path_str: str) -> Path:
    candidate = Path(path_str).expanduser().resolve()
    if candidate.is_dir():
        candidate = candidate / "SKILL.md"
    return candidate


def extract_frontmatter(content: str) -> str:
    match = re.match(r"^---\r?\n(.*?)\r?\n---\r?\n", content, re.DOTALL)
    if not match:
        raise ValueError("No YAML frontmatter found at the top of SKILL.md")
    return match.group(1)


def parse_top_level_scalars(frontmatter_text: str) -> dict[str, str]:
    parsed: dict[str, str] = {}
    for raw_line in frontmatter_text.splitlines():
        if not raw_line or raw_line.startswith((" ", "\t")):
            continue
        if ":" not in raw_line:
            continue
        key, value = raw_line.split(":", 1)
        key = key.strip()
        value = value.strip()
        if not key:
            continue
        if value.startswith(("'", '"')) and value.endswith(("'", '"')) and len(value) >= 2:
            value = value[1:-1]
        parsed[key] = value
    return parsed


def validate_fields(fields: dict[str, str]) -> tuple[list[str], list[str]]:
    issues: list[str] = []
    suggestions: list[str] = []

    for key, description in REQUIRED_FIELDS.items():
        value = fields.get(key, "").strip()
        if not value:
            issues.append(f"missing `{key}`: {description}")
            suggestions.append(SUGGESTIONS[key])

    name = fields.get("name", "").strip()
    if name:
        if "/" in name:
            issues.append("invalid `name`: use a plain skill slug, not `organization/name`")
            suggestions.append("Move the namespace to `organization` and keep `name` as `my-skill`")
        elif not NAME_RE.match(name):
            issues.append("invalid `name`: expected lowercase kebab-case")
            suggestions.append(SUGGESTIONS["name"])

    description = fields.get("description", "").strip()
    if description and ("<" in description or ">" in description or "TODO" in description.upper()):
        issues.append("invalid `description`: replace placeholders and avoid angle brackets")
        suggestions.append(SUGGESTIONS["description"])

    organization = fields.get("organization", "").strip()
    if organization and not ORG_RE.match(organization):
        issues.append("invalid `organization`: expected slug characters [a-z0-9_-]")
        suggestions.append(SUGGESTIONS["organization"])

    author = fields.get("author", "").strip()
    if author and not ORG_RE.match(author):
        issues.append("invalid `author`: expected slug-style maintainer identifier")
        suggestions.append(SUGGESTIONS["author"])

    version = fields.get("version", "").strip()
    if version and not SEMVER_RE.match(version):
        issues.append("invalid `version`: expected semver like 1.0.0")
        suggestions.append(SUGGESTIONS["version"])

    return issues, list(dict.fromkeys(suggestions))


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: check_metadata.py <path-to-SKILL.md-or-skill-dir>")
        return 1

    skill_md = resolve_skill_md(sys.argv[1])
    if not skill_md.exists():
        print(f"Metadata gate failed: SKILL.md not found at {skill_md}")
        return 1

    try:
        content = skill_md.read_text(encoding="utf-8")
        frontmatter = extract_frontmatter(content)
    except ValueError as exc:
        print(f"Metadata gate failed: {exc}")
        return 1

    fields = parse_top_level_scalars(frontmatter)
    issues, suggestions = validate_fields(fields)

    if issues:
        print("Metadata gate: FAIL")
        print("Missing or invalid metadata:")
        for issue in issues:
            print(f"- {issue}")
        if suggestions:
            print("Suggestions:")
            for suggestion in suggestions:
                print(f"- {suggestion}")
        return 1

    print("Metadata gate: PASS")
    print(f"Validated required metadata for {skill_md}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())