#!/usr/bin/env python3
"""
Quick validation script for skills - minimal version

Canonical SKILL.md layout: `name`, `description`, and `license` stay at the top
level; `organization`, `author`, `version`, `homepage`, `tags`, `files`, and
`draft` live under `metadata`.
"""

import sys
import os
import re
import yaml
from pathlib import Path
from urllib.parse import urlparse


NAME_RE = re.compile(r"^[a-z0-9]+(?:[-_][a-z0-9]+)*$")
ORG_RE = re.compile(r"^[a-z0-9_-]+$")
SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$")

ALLOWED_TOP_LEVEL = {'name', 'description', 'license', 'metadata'}
REQUIRED_TOP_LEVEL = ('name', 'description', 'license')
REQUIRED_METADATA = ('organization', 'author', 'version', 'homepage')


def validate_skill(skill_path):
    """Basic validation of a skill"""
    skill_path = Path(skill_path)

    # Check SKILL.md exists
    skill_md = skill_path / 'SKILL.md'
    if not skill_md.exists():
        return False, "SKILL.md not found"

    # Read and validate frontmatter
    content = skill_md.read_text()
    if not content.startswith('---'):
        return False, "No YAML frontmatter found"

    # Extract frontmatter
    match = re.match(r'^---\n(.*?)\n---', content, re.DOTALL)
    if not match:
        return False, "Invalid frontmatter format"

    frontmatter_text = match.group(1)

    # Parse YAML frontmatter
    try:
        frontmatter = yaml.safe_load(frontmatter_text)
        if not isinstance(frontmatter, dict):
            return False, "Frontmatter must be a YAML dictionary"
    except yaml.YAMLError as e:
        return False, f"Invalid YAML in frontmatter: {e}"

    # Only name, description, license, and metadata may sit at the top level.
    unexpected_keys = set(frontmatter.keys()) - ALLOWED_TOP_LEVEL
    if unexpected_keys:
        return False, (
            f"Unexpected key(s) at the top level of SKILL.md frontmatter: "
            f"{', '.join(sorted(unexpected_keys))}. Only name, description, license, and "
            f"metadata are allowed; move other fields under `metadata:`."
        )

    for key in REQUIRED_TOP_LEVEL:
        if key not in frontmatter:
            return False, f"Missing '{key}' in frontmatter"

    metadata = frontmatter.get('metadata')
    if metadata is None:
        return False, "Missing 'metadata' in frontmatter"
    if not isinstance(metadata, dict):
        return False, f"Metadata must be a mapping, got {type(metadata).__name__}"

    for key in REQUIRED_METADATA:
        if key not in metadata:
            return False, f"Missing 'metadata.{key}' in frontmatter"

    # Extract name for validation
    name = frontmatter.get('name', '')
    if not isinstance(name, str):
        return False, f"Name must be a string, got {type(name).__name__}"
    name = name.strip()
    if name:
        # Check naming convention (hyphen-case: lowercase with hyphens)
        if not NAME_RE.match(name):
            return False, f"Name '{name}' should be lowercase kebab-case or snake_case"
        if name.startswith('-') or name.endswith('-') or '--' in name:
            return False, f"Name '{name}' cannot start/end with hyphen or contain consecutive hyphens"
        # Check name length (max 64 characters per spec)
        if len(name) > 64:
            return False, f"Name is too long ({len(name)} characters). Maximum is 64 characters."

    organization = metadata.get('organization')
    if not isinstance(organization, str):
        return False, f"Organization must be a string, got {type(organization).__name__}"
    organization = organization.strip()
    if not organization:
        return False, "Organization cannot be empty when present"
    if not ORG_RE.match(organization):
        return False, f"Organization '{organization}' must match ^[a-z0-9_-]+$"

    version = metadata.get('version', '')
    if not isinstance(version, str):
        return False, f"Version must be a string, got {type(version).__name__}"
    version = version.strip()
    if not version:
        return False, "Version cannot be empty"
    if not SEMVER_RE.match(version):
        return False, f"Version '{version}' must be valid semver"

    author = metadata.get('author', '')
    if not isinstance(author, str):
        return False, f"Author must be a string, got {type(author).__name__}"
    if not author.strip():
        return False, "Author cannot be empty"

    homepage = metadata.get('homepage', '')
    if not isinstance(homepage, str):
        return False, f"Homepage must be a string, got {type(homepage).__name__}"
    homepage = homepage.strip()
    if not homepage:
        return False, "Homepage cannot be empty"
    parsed_homepage = urlparse(homepage)
    if parsed_homepage.scheme not in ('http', 'https') or not parsed_homepage.netloc:
        return False, f"Homepage '{homepage}' must be an absolute http(s) URL"

    # Extract and validate description
    description = frontmatter.get('description', '')
    if not isinstance(description, str):
        return False, f"Description must be a string, got {type(description).__name__}"
    description = description.strip()
    if description:
        # Check for angle brackets
        if '<' in description or '>' in description:
            return False, "Description cannot contain angle brackets (< or >)"
        # Check description length (max 1024 characters per spec)
        if len(description) > 1024:
            return False, f"Description is too long ({len(description)} characters). Maximum is 1024 characters."

    license_name = frontmatter.get('license', '')
    if not isinstance(license_name, str):
        return False, f"License must be a string, got {type(license_name).__name__}"
    if not license_name.strip():
        return False, "License cannot be empty"

    tags = metadata.get('tags')
    if tags is not None:
        if not isinstance(tags, list) or any(not isinstance(tag, str) or not tag.strip() for tag in tags):
            return False, "Tags must be an array of non-empty strings"

    files = metadata.get('files')
    if files is not None:
        if not isinstance(files, list) or any(not isinstance(file, str) or not file.strip() for file in files):
            return False, "Files must be an array of non-empty strings"

    draft = metadata.get('draft')
    if draft is not None and not isinstance(draft, bool):
        return False, "Draft must be a boolean"

    return True, "Skill is valid!"

if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: python quick_validate.py <skill_directory>")
        sys.exit(1)
    
    valid, message = validate_skill(sys.argv[1])
    print(message)
    sys.exit(0 if valid else 1)
