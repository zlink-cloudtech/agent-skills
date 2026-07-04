#!/usr/bin/env python3
"""
Quick validation script for skills - minimal version
"""

import sys
import os
import re
import yaml
from pathlib import Path


NAME_RE = re.compile(r"^[a-z0-9]+(?:[-_][a-z0-9]+)*$")
ORG_RE = re.compile(r"^[a-z0-9_-]+$")
SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$")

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

    # Define allowed properties
    ALLOWED_PROPERTIES = {
        'name',
        'organization',
        'version',
        'description',
        'author',
        'license',
        'tags',
        'files',
        'draft',
        'platforms',
        'allowed-tools',
        'metadata',
    }

    # Check for unexpected properties (excluding nested keys under metadata)
    unexpected_keys = set(frontmatter.keys()) - ALLOWED_PROPERTIES
    if unexpected_keys:
        return False, (
            f"Unexpected key(s) in SKILL.md frontmatter: {', '.join(sorted(unexpected_keys))}. "
            f"Allowed properties are: {', '.join(sorted(ALLOWED_PROPERTIES))}"
        )

    # Check required fields
    if 'name' not in frontmatter:
        return False, "Missing 'name' in frontmatter"
    if 'version' not in frontmatter:
        return False, "Missing 'version' in frontmatter"
    if 'description' not in frontmatter:
        return False, "Missing 'description' in frontmatter"
    if 'author' not in frontmatter:
        return False, "Missing 'author' in frontmatter"
    if 'license' not in frontmatter:
        return False, "Missing 'license' in frontmatter"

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

    organization = frontmatter.get('organization')
    if organization is not None:
        if not isinstance(organization, str):
            return False, f"Organization must be a string, got {type(organization).__name__}"
        organization = organization.strip()
        if not organization:
            return False, "Organization cannot be empty when present"
        if not ORG_RE.match(organization):
            return False, f"Organization '{organization}' must match ^[a-z0-9_-]+$"

    version = frontmatter.get('version', '')
    if not isinstance(version, str):
        return False, f"Version must be a string, got {type(version).__name__}"
    version = version.strip()
    if not version:
        return False, "Version cannot be empty"
    if not SEMVER_RE.match(version):
        return False, f"Version '{version}' must be valid semver"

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

    author = frontmatter.get('author', '')
    if not isinstance(author, str):
        return False, f"Author must be a string, got {type(author).__name__}"
    if not author.strip():
        return False, "Author cannot be empty"

    license_name = frontmatter.get('license', '')
    if not isinstance(license_name, str):
        return False, f"License must be a string, got {type(license_name).__name__}"
    if not license_name.strip():
        return False, "License cannot be empty"

    tags = frontmatter.get('tags')
    if tags is not None:
        if not isinstance(tags, list) or any(not isinstance(tag, str) or not tag.strip() for tag in tags):
            return False, "Tags must be an array of non-empty strings"

    files = frontmatter.get('files')
    if files is not None:
        if not isinstance(files, list) or any(not isinstance(file, str) or not file.strip() for file in files):
            return False, "Files must be an array of non-empty strings"

    draft = frontmatter.get('draft')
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