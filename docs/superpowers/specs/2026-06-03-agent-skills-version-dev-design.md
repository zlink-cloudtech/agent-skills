# Agent-Skills Version Dev Workflow Design

## Context

The `agent-skills` repository currently uses the root `VERSION` file as the single source of truth for release versioning. Existing scripts only accept plain semver in the form `x.y.z`:

- `scripts/version-bump.sh` computes the next release version, syncs manifests, commits, tags, and pushes.
- `scripts/version-sync.sh` propagates `VERSION` to package manifests, CLI source, and Helm chart metadata.
- `scripts/check-versions.sh` verifies all synced files exactly match `VERSION`.
- `tests/integration/versioning.test.ts` covers consistency and patch bump behavior around plain semver.

The requested change is to support a development-only version command exposed as `pnpm version:dev`. A dev version must append a deterministic suffix based on the current commit hash, without entering the existing release/tag workflow.

## Goals

- Add `pnpm version:dev` for generating a dev version from the current base version.
- Use the format `x.y.z-dev-<hash8>` where `<hash8>` is the current commit short hash.
- Keep `VERSION` as the single source of truth.
- Allow consistency checks and manifest sync to work for both release and dev versions.
- Make `pnpm version:bump` normalize dev versions back into the next release version.

## Non-Goals

- No support for preview numbering such as `preview.1`, `preview.2`.
- No automatic publishing or tagging for dev versions.
- No redesign of the existing release workflow.
- No migration of versioning logic from shell scripts to a Node implementation in this change.

## Version Semantics

Two version formats are valid after this change:

- Release version: `x.y.z`
- Dev version: `x.y.z-dev-<hash8>`

Rules:

1. `pnpm version:dev` converts the current base version into a dev version by appending `-dev-<hash8>`.
2. If the current version is already a dev version, `pnpm version:dev` recomputes the suffix from the current commit and rewrites the version as `x.y.z-dev-<newhash8>` using the same base version.
3. `pnpm version:bump` treats a dev version as being based on `x.y.z` and computes the next release from that base.
4. The default bump remains patch, so `1.0.4-dev-deadbeef` becomes `1.0.5`.
5. `--minor` and `--major` continue to follow standard semver reset rules:
   - `minor`: `x.(y+1).0`
   - `major`: `(x+1).0.0`
6. Explicit release targets such as `pnpm version:bump 2.0.0` remain supported.
7. Explicit dev targets are not supported through `version:bump`.

## Recommended Approach

Extend the existing shell-based versioning workflow instead of introducing a new implementation stack.

This approach is preferred because:

- It preserves the current repository convention where shell scripts own version orchestration.
- The release workflow already depends on `version-bump.sh` behavior and should stay stable.
- The required feature is small and local: version parsing expands, but the core workflow remains unchanged.
- The test surface can remain centered in the existing integration test file.

Alternatives considered:

- Rewriting version logic into a Node script would improve parsing ergonomics but increases scope and introduces an unnecessary architecture change.
- Adding only `version:dev` without updating `version-sync.sh` and `check-versions.sh` would leave the repository in a broken state whenever a dev version is generated.

## Components and Responsibilities

### `package.json`

- Add a new script entry for `version:dev`.
- Keep `version:bump` mapped to the release bump script.

### `scripts/version-dev.sh`

New script with a narrow responsibility:

- Read `VERSION`.
- Parse either a release or dev version.
- Resolve the current `HEAD` short hash with a fixed width of 8 characters.
- Produce `x.y.z-dev-<hash8>` using the base release version.
- Write the new version back to `VERSION`.
- Invoke `scripts/version-sync.sh`.
- Do not commit, tag, or push.

### `scripts/version-bump.sh`

Extend the current script so it can read both valid formats from `VERSION`.

Behavior:

- If `VERSION` is `x.y.z`, use it directly as the bump base.
- If `VERSION` is `x.y.z-dev-<hash8>`, extract `x.y.z` as the bump base.
- Default bump from a dev version produces the next patch release.
- Explicit target versions remain release-only.
- Existing `--push-ref` and `--no-commit` behavior stays unchanged.

### `scripts/version-sync.sh`

- Continue to treat `VERSION` as the authoritative value.
- Relax validation so both release and dev formats are accepted.
- Sync the exact string to:
  - `backend/package.json`
  - `cli/package.json`
  - `cli/src/index.ts`
  - `skills/.../templates/cli-index.ts`
  - `charts/skills-registry/Chart.yaml`

The script remains a pure synchronization layer and does not compute versions.

### `scripts/check-versions.sh`

- Relax validation so both release and dev formats are accepted.
- Continue to fail when any synced file differs from `VERSION`.
- Continue to print a source-of-truth section and per-file comparisons.

### Release Workflow

`.github/workflows/release.yml` remains unchanged in behavior.

- It continues to call `scripts/version-bump.sh` for release creation.
- It continues to create release tags only for normalized release versions.
- Dev versions remain local or manually managed repository state and do not become part of the automated publish pipeline.

## Data Flow

### `pnpm version:dev`

1. `version-dev.sh` reads `VERSION`.
2. The script validates the current value as either `x.y.z` or `x.y.z-dev-<hash8>`.
3. It derives the base release version `x.y.z`.
4. It resolves the current commit hash as an 8-character short hash.
5. It writes `x.y.z-dev-<hash8>` back to `VERSION`.
6. It runs `version-sync.sh`.
7. All manifests and metadata match the new dev version.

### `pnpm version:bump`

1. `version-bump.sh` reads `VERSION`.
2. The script validates the value as either release or dev format.
3. It derives the base release version `x.y.z`.
4. It computes the next release according to patch, minor, major, or explicit version input.
5. It writes the normalized release version back to `VERSION`.
6. It runs `version-sync.sh`.
7. Existing commit, tag, and push behavior continues unchanged unless `--no-commit` is set.

## Error Handling

The scripts should fail fast with explicit error messages.

### Invalid version state

If `VERSION` is neither:

- `x.y.z`, nor
- `x.y.z-dev-<hash8>`

then `version-dev.sh`, `version-bump.sh`, `version-sync.sh`, and `check-versions.sh` must exit non-zero with an error that states the accepted formats.

### Git hash resolution failure

If `version-dev.sh` cannot resolve the current commit hash, it must exit non-zero.

Examples:

- repository has no commits yet
- git is unavailable
- `HEAD` cannot be resolved

The script must not synthesize placeholder hashes.

### Invalid explicit bump input

`version-bump.sh` must continue rejecting unknown flags or explicit versions outside release semver.

Examples of rejected explicit inputs:

- `1.0`
- `v1.0`
- `1.0.0-dev-deadbeef`
- arbitrary strings

## Testing Strategy

Extend `tests/integration/versioning.test.ts` rather than creating a separate test suite.

Required coverage:

1. Release version is still valid and continues to match the existing sync targets.
2. `version-sync.sh` accepts and propagates a dev version.
3. `check-versions.sh` accepts a dev version when all targets match.
4. `check-versions.sh` still fails when any synced target drifts from a dev version.
5. `version:dev` behavior from a release base produces `x.y.z-dev-<hash8>`.
6. Re-running dev generation on an existing dev version rewrites the hash without stacking suffixes.
7. Patch bump from a dev version normalizes to the next release version.
8. Minor bump from a dev version normalizes to the next minor release with patch reset.
9. Major bump from a dev version normalizes to the next major release with minor and patch reset.
10. Explicit release target remains supported and results in a plain release version.

Where practical, fixture-based tests should continue to exercise the shell scripts directly using temporary directories, matching the existing style in `versioning.test.ts`.

## Implementation Boundaries

This design intentionally keeps the versioning surface small:

- No release workflow rewrite
- No new persistent metadata beyond `VERSION`
- No support for multiple prerelease channels
- No changes to publish workflow triggers

The resulting behavior is easy to reason about:

- `version:dev` produces a deterministic dev build marker for the current commit.
- `version:bump` always returns the repository to a normalized release version.
- `version:check` remains the safety gate for consistency.

## Acceptance Criteria

- `pnpm version:dev` exists and updates `VERSION` plus all synced targets to `x.y.z-dev-<hash8>`.
- `pnpm version:check` passes after running `pnpm version:dev`.
- `pnpm version:bump` from a dev version yields the next normalized release version.
- `pnpm version:bump --minor` and `pnpm version:bump --major` behave correctly from dev state.
- `pnpm version:bump 2.0.0` remains supported.
- Release workflow behavior remains unchanged for official releases.