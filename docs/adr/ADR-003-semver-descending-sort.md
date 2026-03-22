# ADR-003: Semver Descending Sort for "Latest" Version

**Status**: Accepted  
**Date**: 2026-03-22  
**Deciders**: zlink-cloudtech team

---

## Context

Multiple versions of a skill can be published. The CLI resolves "latest" when no version is specified in a ref (`author/name` without `@version`). The registry needs a deterministic, reproducible definition of "latest".

## Decision

The latest version of a skill is the **highest semantic version** according to `semver.sort()`, regardless of upload order. `StorageService.listVersions()` returns versions sorted semver-descending; callers take `versions[0]` for "latest". The `GET /skills` endpoint also uses this convention to report `latestVersion` in each `SkillSummary`.

## Rationale

Upload order is an unreliable proxy for recency:
- A patch release (`1.0.1`) can be uploaded after a newer minor release (`1.1.0`).
- Re-uploads, backfills, or out-of-order publishing all produce incorrect results if sorted by time.
- Semver provides a well-defined, universally understood total ordering: the highest version number is unambiguously "latest" by convention.

The `semver` package is a direct dependency of the backend and implements the correct comparison semantics for semver precedence rules (pre-release, build metadata, etc.).

## Alternatives Considered

- **Upload timestamp order**: Non-reproducible across environments; breaks if a patch is uploaded after a later future release.
- **Manufacturer-supplied "latest" flag**: Adds mutable state and API complexity; prone to human error.

## Consequences

- **Positive**: Deterministic and reproducible — "latest" is the same everywhere.
- **Positive**: Users can patch old versions without changing what "latest" resolves to.
- **Positive**: Aligns with npm and other package registries' conventions.
- **Negative**: Pre-release versions (e.g., `2.0.0-beta.1`) may be above `1.x.x` stable in semver ordering. Callers must be aware of pre-release semantics if used.
