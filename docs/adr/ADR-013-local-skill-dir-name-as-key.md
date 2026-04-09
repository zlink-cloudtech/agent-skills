# ADR-013: Local Skill Directory Name as Identity Key

**Status**: Accepted  
**Date**: 2026-04-08  
**Branch**: `feat/002-local-skills-scan`

---

## Context

The `skillkit` CLI introduces support for scanning a project-local `skills.local/` directory,
where each subdirectory represents a skill available for local installation. Each subdirectory
contains a `skill.json` manifest whose `name` field follows the `<author>/<skill-name>` convention
used by registry-sourced skills (e.g., `"name": "my-org/my-tool"`).

When a user runs `skillkit download my-tool`, the system must determine which subdirectory in
`skills.local/` (if any) corresponds to the requested name `my-tool`. Two candidate identity
keys exist:

1. **Directory name**: `skills.local/my-tool/` → key is `"my-tool"`.
2. **`skill.json` `name` field**: `"name": "my-org/my-tool"` → key derived by stripping the
   author prefix → `"my-tool"`.

---

## Decision

Use the **directory name** (`skills.local/<dirName>/`) as the sole unique identity key for
local skill lookup. The `name` field in `skill.json` is used only for display and metadata
purposes — it is **not** the primary key for local skill resolution.

---

## Consequences

**Positive**:
- Simple and predictable: `skillkit download my-tool` always maps directly to
  `skills.local/my-tool/` without parsing the `skill.json` `name` field.
- Avoids ambiguity when `skill.json` `name` contains an author prefix (`my-org/my-tool`)
  that differs from the directory name — directory name wins.
- Eliminates the need to load `skill.json` before resolving which directory to open;
  the filesystem itself provides the identity.
- Consistent with how git and other tooling treats directory names as canonical identifiers.

**Negative / Trade-offs**:
- If the directory name and the `name` field in `skill.json` diverge (e.g., directory is
  `my-tool` but `skill.json` has `"name": "my-org/different-tool"`), the CLI uses the
  directory name. This is documented behavior but requires authors to keep both in sync.
- The `author` segment of `skill.json.name` has no role in local skill identity — local
  skills are single-author per project by convention.

**Neutral**:
- The `local:` prefix syntax in `.skillkit.yaml` (e.g., `local:my-tool`) also uses the
  directory name — consistent with this decision.
- Display output (e.g., `skillkit show my-tool`) renders the full `skill.json` `name` field
  for readability while lookup is by directory name.

---

## Alternatives Considered

### Use `skill.json` `name` field (strip author prefix)

Parsing `"name": "my-org/my-tool"` → strip prefix → `"my-tool"`.

Rejected because:
- Requires reading `skill.json` before the identity is known; adds I/O in the lookup path.
- If `skill.json` is malformed or missing, no identity can be derived — a worse failure mode
  than a directory name that is always available.
- Potential confusion when directory name ≠ stripped `skill.json` name.

### Support both (directory name OR name-field lookup)

Allow `skillkit download my-tool` to match either `skills.local/my-tool/` *or* a directory
whose `skill.json` has `"name": "*/my-tool"`.

Rejected because:
- Introduces ambiguity when multiple directories match (e.g., `skills.local/my-tool/` and
  `skills.local/other/skill.json` with `"name": "*/my-tool"`).
- Complicates the implementation without a clear user benefit.
