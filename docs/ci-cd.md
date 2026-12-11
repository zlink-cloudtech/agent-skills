# CI/CD Workflows

This document describes the current CI, release, and publish flow for `agent-skills`, including the local dev-version workflow.

## Version Model

`VERSION` is the single source of truth for repository versioning.

Valid working-tree formats:

- `VERSION=x.y.z`
- `BUILD_NUM=<n>`

Derived runtime version formats:

- Release version: `x.y.z`
- Dev version: `x.y.z-dev.<build-num>-<hash8>`

Only plain release versions are tagged and published. Dev versions are local or branch-scoped workspace states.

```text
VERSION                                  <- source of truth file
  ├── VERSION=<release-or-dev-version>
  └── BUILD_NUM=<global-dev-build-counter>
  ↓ (scripts/version.sh sync)
├── backend/package.json                 <- version
├── cli/package.json                     <- version
├── cli/src/index.ts                     <- .version("...")
└── charts/skills-registry/Chart.yaml
    ├── version
    └── appVersion
```

## Local Version Commands

| Command | Purpose |
| --- | --- |
| `pnpm version:bump` | Require a clean worktree, normalize the current version into the next patch release, create the local `chore: release <version> [skip ci]` commit **and the annotated tag `v<version>`** (nothing is pushed). |
| `pnpm version:bump -- --minor` | Same as above for the next minor release. |
| `pnpm version:bump -- --major` | Same as above for the next major release. |
| `pnpm version:dry-run` | Print the next normalized patch release version without mutating `VERSION` or manifests. |
| `pnpm version:check` | Verify all synced version surfaces match `VERSION`. |
| `pnpm version:dev` | Rewrite `VERSION` as `x.y.z-dev.<build-num>-<hash8>` from the current `HEAD` hash and sync all manifests. |
| `pnpm docker:dev` | Normalize to the current dev version if needed, then build `backend/Dockerfile` locally as `skills-registry:x.y.z-dev.<build-num>-<hash8>`. |
| `pnpm docker:dev -- <docker-registry>` | Normalize to the current dev version if needed, then build `backend/Dockerfile` as `<docker-registry>:x.y.z-dev.<build-num>-<hash8>` without pushing. |
| `pnpm docker:dev -- <docker-registry> --push` | Normalize to the current dev version if needed, then build and push `backend/Dockerfile` as `<docker-registry>:x.y.z-dev.<build-num>-<hash8>`. |
| `bash scripts/version.sh bump patch --no-commit` | Normalize the current version into the next release version without creating a commit or tag. |
| `bash scripts/version.sh sync` | Re-sync package, CLI, local skill, guide skill, and chart version fields from the `VERSION` entry. |
| `bash scripts/version.sh check` | Verify the repo version surfaces match the `VERSION` entry and that `BUILD_NUM` is valid. |

## Workflow Chain

The repository uses a three-step flow:

1. `CI` validates normal pushes and pull requests.
2. `Release` runs after successful CI on `main`, bumps the release version, increments `BUILD_NUM`, syncs manifests, commits, and creates a `vX.Y.Z` tag.
3. `Publish` runs after `Release` succeeds, or from a manual `vX.Y.Z` tag push, and publishes Docker, npm, and Helm artifacts.

## GitHub Actions

### CI

Source: `.github/workflows/ci.yml`

Purpose:

- install dependencies
- run lint and tests
- act as the gate for automated release on `main`

### Release

Source: `.github/workflows/release.yml` — the only release pipeline. It both cuts a release and
publishes every artifact.

Trigger:

- `push` of tags matching `v*.*.*` — this is the entry point for publishing
- `workflow_run` after `CI` succeeds on `main` — cuts a release (bump job), then publishes in the same run
- manual `workflow_dispatch` — with an existing `tag`, or with a `version` / `bump_type` to cut a new one

Jobs:

| Job | Runs when | Does |
| --- | --- | --- |
| `bump` | `workflow_run` on a successful `CI`, or a dispatch without `tag` | rebase onto `origin/main`, `scripts/version.sh bump --local-commit`, create tag `vX.Y.Z`, push commit + tag |
| `docker` | tag push, dispatch with `tag`, or after `bump` | build and push `ghcr.io/zlink-cloudtech/skills-registry:<version>` and `:latest` |
| `npm` | same | build and publish `@zlink-cloudtech/skillkit` to GitHub Package Registry and create the GitHub Release |
| `helm` | same | lint, package, and push the Helm chart to OCI |
| `skills` | same | `scripts/publish-skills.sh` publishes every `skills/<name>/SKILL.md` to the skillkit registry |

The `npm` and `skills` jobs validate version consistency with `bash scripts/version.sh check`
before publishing; the `skills` job needs `secrets.SKILLKIT_REGISTRY` and `secrets.SKILLKIT_TOKEN`
and skips publishing when the token is empty.

Notes:

- manual dispatch can supply either an explicit release version or a bump type
- release automation never publishes `-dev.<build-num>-<hash8>` versions
- the `bump` job pushes the tag with `GITHUB_TOKEN`, which GitHub does not use to trigger
  workflows, so the publish jobs (which depend on `bump`) run exactly once in that run; a tag
  pushed by a human still triggers the publish jobs directly
- `skills/skillkit-guide/SKILL.md` carries the same version as `VERSION` (it is synced by
  `scripts/version.sh sync`), so the published skill version always matches the release

## Manual Release Paths

### Local dry run

```bash
pnpm test
pnpm version:check
pnpm version:dry-run
git status --short   # must be empty before pnpm version:bump
pnpm version:bump    # commits "chore: release X [skip ci]" and tags vX locally
git push --follow-tags   # pushes the commit and the tag → triggers the release pipeline
pnpm version:bump -- --minor
bash scripts/version.sh bump patch --no-commit
pnpm version:check
```

### Manual dev Docker publish

Use the repo-local helper when you need a branch-scoped backend image without going through the release/tag workflow.

```bash
pnpm docker:dev

# Or tag the local build with a registry/repository prefix without pushing
pnpm docker:dev -- repo.zlinkcloudtech.com/library/skills-registry
```

Behavior:

- ensures the `VERSION` entry matches the current `HEAD` in the form `x.y.z-dev.<build-num>-<hash8>`
- builds `backend/Dockerfile`
- uses `skills-registry:<VERSION>` when no registry or repository target is supplied
- does not push by default

To publish the built image, pass `--push`:

```bash
pnpm docker:dev -- repo.zlinkcloudtech.com/library/skills-registry --push
```

With `--push`, the helper requires a Docker registry or repository target and publishes exactly one image tag: `<docker-registry>:<VERSION>`.

### Manual GitHub release dispatch

Use the `Release` workflow's `workflow_dispatch` input when you need:

- an explicit release version such as `1.2.3`
- a non-patch bump such as `minor` or `major`

### Manual publish dispatch

Use the `Publish` workflow's `workflow_dispatch` input with a tag like `v1.2.3` when you need to republish an existing release tag.

## Troubleshooting

### `version:check` fails locally

Run:

```bash
pnpm version:check
```

Then inspect the `VERSION` and `BUILD_NUM` entries, package manifests, `cli/src/index.ts`, `skills.local/skillkit-update-protocol-guide/SKILL.md`, and `charts/skills-registry/Chart.yaml` for drift.

### `version:dev` fails

Common causes:

- the `VERSION` file is missing either `VERSION=` or `BUILD_NUM=`
- the `VERSION` entry is not `x.y.z` or `x.y.z-dev.<build-num>-<hash8>`
- `HEAD` cannot be resolved to an 8-character short hash
- the workspace is not a valid git repository

### `docker:dev` fails

Check these first:

- Docker is installed and the daemon is reachable
- if you omit the registry, expect a local image tag like `skills-registry:x.y.z-dev.<build-num>-<hash8>`
- if you passed `--push`, you are authenticated to the target registry
- `pnpm version:dev` succeeds in the current working tree

### Publish workflow fails after tag creation

Check these first:

- `Release` completed successfully on `main`
- the tag is plain release semver (`vX.Y.Z`)
- `bash scripts/version.sh check` passes on the tagged tree

## Environment Notes

- GitHub Actions uses `GITHUB_TOKEN` by default.
- `secrets.GH_PAT` is optional in `Release`; when present, it allows pushed tags to re-trigger downstream workflows more reliably.
- The repository scripts assume a Bash + GNU `sed` environment, which matches the current Linux CI baseline.

## See Also

- [Development Guide](./dev.md) — local setup, hooks, and common commands
- [Architecture](./architecture.md) — system design and storage behavior
- [AGENTS.md](../AGENTS.md) — repository conventions and implementation notes
