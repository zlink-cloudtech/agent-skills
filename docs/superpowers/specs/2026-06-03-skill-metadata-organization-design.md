# Skill Metadata: Add Optional Organization Field

## Summary

Add an optional `organization` field to `SKILL.md` frontmatter and manifest types so a skill can record its owning organization or owner without changing the meaning of `name`.

The existing `name` field must remain backward-compatible with the original skill convention: it represents the bare `skill-name`, not an `organization/name` composite. Existing skills that omit `organization` must continue to parse, display, package, and resolve exactly as they do today.

## Problem

The current repository documentation and some runtime types assume `name` may contain an `author/name` style composite. That conflicts with the original skill convention the user wants to preserve, where `SKILL.md` uses:

```yaml
name: skill-creator
```

At the same time, the platform still needs a way to record ownership such as `anthropics` without overloading `name` or conflating it with `author`.

## Goals

- Preserve the existing meaning of `name` as plain `skill-name`.
- Add a separate metadata field for organization or owner.
- Support old manifests that do not define `organization`.
- Make display and registry code explicit about when it needs a short name versus a qualified name.
- Minimize code churn by changing schema, parsing, and documentation first, then only the call sites that currently assume `name` is qualified.

## Non-Goals

- Redefining `author`.
- Requiring every skill to declare `organization`.
- Changing CLI ref syntax in this task.
- Reworking on-disk registry storage layout unless a touched call site strictly requires normalization.

## Approaches Considered

### Approach A: Keep composite `name`

Continue storing `organization/name` in `name` and derive organization by splitting on `/`.

This is rejected because it preserves the current mismatch with the original skill convention and continues to overload one field with two meanings.

### Approach B: Reuse `author` as organization

Treat `author` as the owning organization and leave all other fields unchanged.

This is rejected because `author` is authoring metadata, not necessarily ownership metadata. A skill may be authored or maintained by one party while belonging to a different organization.

### Approach C: Add optional `organization` and keep `name` plain

Store `name` as plain `skill-name` and introduce `organization?: string` alongside it. Build a qualified identifier only where needed.

This is the recommended approach because it is backward-compatible, explicit, and keeps metadata semantics clean.

## Recommended Design

### Frontmatter Shape

New preferred manifest shape:

```yaml
---
name: skill-creator
organization: anthropics
description: Creates and improves AI agent skills.
version: "1.0.0"
author: zlink-cloudtech
license: Complete terms in LICENSE.txt
---
```

Backward-compatible manifest shape remains valid:

```yaml
---
name: skill-creator
description: Creates and improves AI agent skills.
version: "1.0.0"
author: zlink-cloudtech
license: Complete terms in LICENSE.txt
---
```

### Data Model

`SkillManifest` gains:

```ts
organization?: string;
```

Rules:

- `name` is required and must be the plain skill name.
- `organization` is optional.
- `author` remains unchanged.
- Code must not infer that `name` contains `/`.

### Derived Identifier Rules

Whenever the system needs a qualified identifier for display or lookup, it must derive it explicitly:

- if `organization` exists: qualified name = `${organization}/${name}`
- otherwise: qualified name = `name`

This distinction should be reflected in naming at touched call sites, for example by using terms such as `qualifiedName`, `displayName`, or `skillRef`, rather than reusing `name` ambiguously.

### Parsing and Validation

Frontmatter parsing must:

- read `organization` when present
- preserve current behavior when absent
- stop documenting or validating `name` as `organization/name`

Validation for `name` should target the plain skill name format only. Validation for `organization`, if present, should use the same slug character policy already accepted for author-like identifiers.

### Documentation Updates

Update docs and examples that currently describe:

- `name: "<author>/<skill-name>"`
- regexes that require a slash in `name`
- examples such as `anthropics/skill-creator` inside `SKILL.md` frontmatter

These should be rewritten to show:

- `name: "skill-creator"`
- `organization: "anthropics"`

CLI ref syntax like `<author>/<name>[@version]` is separate and should remain documented as-is unless a later task intentionally redesigns external refs.

## Impacted Areas

The minimum expected implementation surface is:

- manifest types in CLI and backend
- frontmatter parser(s)
- documentation describing `SKILL.md` schema
- sample skill manifests that currently use composite `name`
- any display or registry code in the touched path that assumes `manifest.name` is already qualified

Potentially impacted code paths should be reviewed locally for assumptions, especially:

- catalog building
- registry API response shaping
- packaging metadata generation
- local skill scanning

## Migration Strategy

No bulk migration is required.

- Old manifests without `organization` remain valid.
- Existing composite-name examples in this repository should be updated to the new preferred format.
- Runtime logic should tolerate missing `organization` and avoid forcing rewrites for untouched external skills.

If any internal fixture or sample skill currently embeds a composite `name`, it should be updated as part of the implementation so repository examples reflect the preferred format.

## Testing Strategy

Implementation should add or update tests that cover:

- parsing a manifest with `organization`
- parsing a manifest without `organization`
- preserving plain `name` in both cases
- deriving qualified display name only when `organization` exists
- ensuring existing ref parsing behavior is unchanged unless intentionally modified in a separate task

## Risks

- Some code may currently treat `manifest.name` as a globally unique qualified identifier. Those call sites must be updated carefully to avoid collisions or confusing UI output.
- If registry storage or API contracts implicitly depend on composite `name`, documentation-only fixes will be insufficient; those assumptions must be made explicit and corrected in implementation.
- Distinguishing `author` from `organization` may surface latent naming confusion in tests or docs.

## Acceptance Criteria

- `SKILL.md` supports optional `organization`.
- `name` remains plain `skill-name`.
- Existing manifests without `organization` continue to work.
- Repository docs no longer state that `name` must be `author/skill-name` in frontmatter.
- Touched runtime code derives qualified names explicitly instead of assuming `name` is already qualified.