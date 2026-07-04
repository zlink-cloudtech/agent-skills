# Agent-Skills Dev Docker Publish Design

**Date:** 2026-06-03

## Context

`agent-skills` already supports local dev-version generation through `pnpm version:dev`, and it already contains a local Docker helper script at `scripts/build-dev-image.sh`. That helper currently builds local images tagged as `dev-<sha>` and optionally prefixes a registry path through the `REGISTRY` environment variable, but it does not align with the repository's dev version contract of `x.y.z-dev-<hash8>`, and it does not push images.

At the workspace level, `scaffold-aicoding` manages child repositories through `.repos.json` and `scripts/repos.py`, but it has no way to carry per-repo Docker registry configuration or invoke repo-specific publish helpers.

The requested change is to support manually pushing a dev Docker image for `agent-skills` to a specified Docker registry, using the same tag format as `pnpm version:dev`, and to let the root workspace read that registry from `.repos.json` and forward it into the repo-specific publish flow.

## Goals

- Allow `agent-skills` to build and push a dev Docker image with tag format `x.y.z-dev-<hash8>`.
- Require the Docker registry or repository target to be explicitly provided by the caller.
- Make the `agent-skills` publish helper self-sufficient: if the current repo version does not already match the current `HEAD` dev version, it must normalize by running `pnpm version:dev` before building.
- Extend `scaffold-aicoding/.repos.json` with an optional `docker-registry` field.
- Add a root workspace script that reads `.repos.json`, resolves the configured Docker registry for a repo, and forwards it into that repo's dev image publish script.
- Keep the root workspace generic in shape, while only `agent-skills` is supported by implementation in this change.

## Non-Goals

- No automatic CI/CD publish flow for dev images.
- No changes to release/tag-based publish workflows in `agent-skills`.
- No changes to Helm values or deployment manifests in `services`.
- No generalized command-template system inside `.repos.json`.
- No `latest` or floating dev alias tags for the new publish flow.

## Key Decisions

### 1. Repo-local publish logic owns dev version normalization

`agent-skills` will own the logic for verifying and normalizing the repository version before building the image. The root workspace will not inspect `VERSION`, compute tags, or infer Dockerfile locations.

This keeps behavior consistent whether the helper is run directly inside `agent-skills` or invoked indirectly through the root workspace.

### 2. Root workspace only handles config lookup and delegation

`scaffold-aicoding` will gain a root-level command that:

- resolves a repo entry from `.repos.json`
- reads the repo's `docker-registry`
- verifies the local repo directory exists
- invokes the repo's dev Docker publish helper
- returns the helper's exit code unchanged

The root layer will not duplicate child-repo logic.

### 3. `.repos.json` remains backward-compatible

`docker-registry` will be optional. Existing repo entries remain valid without change. Only repos that opt into this field participate in the new publish path.

### 4. The dev image is tagged only with the exact dev version

The new flow will push exactly one image tag:

`<docker-registry>:<VERSION>`

where `VERSION` must be `x.y.z-dev-<hash8>` after normalization. The flow does not push `latest`, `dev-latest`, or raw commit-only aliases.

## Architecture

## `agent-skills`

### Existing anchor

The current anchor is `scripts/build-dev-image.sh`, which already encapsulates Docker build behavior for the backend image. This script is the nearest owning surface for the requested behavior and should be extended or replaced rather than duplicated.

### New behavior

The repo-local helper will:

1. require a target Docker registry/repository argument such as `repo.zlinkcloudtech.com/library/skills-registry`
2. resolve the current `HEAD` short hash in 8-character form
3. read `VERSION`
4. detect whether `VERSION` already equals `<base>-dev-<current-hash8>`
5. if not, run `pnpm version:dev`
6. re-read `VERSION` and validate it matches `x.y.z-dev-<hash8>`
7. build the backend Docker image from `backend/Dockerfile`
8. tag it as `<docker-registry>:<VERSION>`
9. push that exact tag

The helper may expose a dry-run/internal helper structure for testability, but the externally visible contract is: given a registry target, publish a dev image whose tag matches the repo's synchronized dev version.

### Error handling

The helper fails fast when:

- the registry/repository argument is missing
- the current git hash cannot be resolved to 8 hex characters
- `pnpm version:dev` fails
- the resulting `VERSION` is still invalid after normalization
- Docker build fails
- Docker push fails

Each error should preserve actionable context in stderr.

## `scaffold-aicoding`

### Configuration model

Each repo entry in `.repos.json` may now include:

```json
{
  "name": "agent-skills",
  "url": "https://github.com/zlink-cloudtech/agent-skills.git",
  "branch": "main",
  "base": "main",
  "docker-registry": "repo.zlinkcloudtech.com/library/skills-registry"
}
```

### Root command behavior

The root script will:

1. accept a target repo name
2. load `.repos.json`
3. find the matching repo entry
4. require a configured `docker-registry`
5. verify the repo is supported for dev Docker publish
6. invoke that repo's publish helper with the configured registry

The root command is structurally generic, but this change only wires support for `agent-skills`. Unsupported repos must fail with a direct message rather than silently doing nothing.

## Data Flow

### Direct repo flow

Caller -> `agent-skills` publish helper -> optional `pnpm version:dev` -> synchronized `VERSION` -> Docker build -> Docker push

### Root workspace flow

Caller -> root workspace publish command -> `.repos.json` lookup -> configured `docker-registry` -> repo-local helper -> optional `pnpm version:dev` -> Docker build -> Docker push

## Compatibility

- Existing `.repos.json` files remain valid because `docker-registry` is optional.
- Existing `scripts/repos.py sync` behavior remains unchanged.
- Existing release workflows in `agent-skills` remain unchanged.
- Existing local dev image helper behavior based on `dev-<sha>` is intentionally replaced by the repository-wide dev version contract for publish behavior.

## Files In Scope

### `agent-skills`

- Modify `scripts/build-dev-image.sh` or replace it with an equivalent repo-local dev publish helper.
- Modify `package.json` to expose the helper through a script entry if needed.
- Modify `tests/integration/versioning.test.ts` or add a neighboring integration test for the new helper behavior.
- Update `docs/ci-cd.md` and `docs/dev.md` to document manual dev image publish usage.

### `scaffold-aicoding`

- Modify `.repos.json` to add `docker-registry` for `agent-skills`.
- Modify `scripts/repos.py` or add a neighboring root helper command for dev image publish delegation.
- Extend `tests/test_repos.py` to cover config parsing and repo delegation behavior.
- Update root documentation if command usage needs to be discoverable from workspace docs.

## Testing Strategy

### `agent-skills`

Add script-focused tests that cover:

- missing registry argument fails
- stale or release `VERSION` triggers `pnpm version:dev`
- already-current dev `VERSION` skips unnecessary rewrite
- final image reference uses `<registry>:<x.y.z-dev-hash8>`

Tests should verify command construction and version state transitions without requiring a real Docker registry push.

### `scaffold-aicoding`

Add root-level tests that cover:

- repo entry parsing with optional `docker-registry`
- failure when the field is missing for a publish request
- delegation to the repo-local helper for `agent-skills`
- failure for unsupported repos

## Acceptance Criteria

1. `agent-skills` can publish a dev Docker image to a manually supplied registry/repository target.
2. The published image tag matches the synchronized repo version in the form `x.y.z-dev-<hash8>`.
3. If the repo is not already on the correct current dev version, the repo-local helper first normalizes through `pnpm version:dev`.
4. `scaffold-aicoding/.repos.json` supports an optional `docker-registry` field.
5. A root workspace command can resolve that field for `agent-skills` and delegate the publish action.
6. Existing sync/release behavior remains unchanged.
7. Automated tests cover both the repo-local publish logic and the root workspace delegation behavior.
