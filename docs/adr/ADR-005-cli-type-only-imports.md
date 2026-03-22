# ADR-005: CLI Imports Backend Types Directly (type-only)

**Status**: Accepted  
**Date**: 2026-03-22  
**Deciders**: zlink-cloudtech team

---

## Context

`cli/` and `backend/` are two independently publishable packages in a pnpm monorepo. Both share wire types: `SkillManifest`, `SkillVersion`, and `SkillSummary`. Duplicating these definitions creates a drift risk.

The project constitution (Principle I) requires that `cli/` has **zero runtime imports** from `backend/`.

## Decision

`cli/src/lib/registry-client.ts` (and other CLI modules) import `SkillManifest`, `SkillSummary`, and `SkillVersion` from `backend/src/types/skill.ts` as **`type`-only imports** (`import type { ... } from ...`).

`backend/` is declared as a `devDependency` of `cli/` to ensure the types are available at compile time but are not bundled at runtime.

## Rationale

`type`-only imports in TypeScript are completely erased by the compiler — they produce zero output in the emitted JavaScript. The published CLI npm package contains no reference to `backend/` at runtime.

This approach:
- Eliminates type duplication (DRY principle).
- Keeps types in sync automatically when the schema changes.
- Satisfies the constitution requirement of no runtime coupling.
- Is enforced by TypeScript's `type`-only import syntax and the `backend/` `devDependency` declaration.

## Alternatives Considered

- **Duplicate types in `cli/`**: Creates type drift risk when the API schema evolves; requires manual synchronisation.
- **Shared `types/` package**: Adds a third published package with its own versioning lifecycle. Overhead not justified for a monorepo with two consumers.
- **Runtime imports from `backend/`**: Violates the constitution's package isolation requirement and would create a hard runtime dependency, preventing independent deployment.

## Consequences

- **Positive**: Types stay in sync automatically; no duplication.
- **Positive**: Zero runtime coupling between packages.
- **Negative**: When `backend/src/types/skill.ts` changes, both packages must be rebuilt. This is handled automatically by pnpm workspace tooling.
- **Negative**: Developers must remember to use `import type` and not accidentally introduce value imports.
