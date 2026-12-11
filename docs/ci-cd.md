# CI/CD Workflows

This document describes the current CI and release flow for `agent-skills`, including the local dev-version workflow.

Releases are human-driven. No commit ever bumps a version or creates a tag on its own: a developer decides when to release, and the `Release` workflow only builds and publishes what that tag points at.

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
├── package.json                         <- version (what `pnpm version` bumps)
├── backend/package.json                 <- version
├── cli/package.json                     <- version
├── cli/src/index.ts                     <- .version("...")
├── skills.local/skillkit-update-protocol-guide/SKILL.md
│   └── metadata.version
└── charts/skills-registry/Chart.yaml
    ├── version
    └── appVersion
```

## Releasing

Tagging is a deliberate human action, performed from a clean worktree on the development machine.
One command performs the whole local release:

```bash
pnpm release patch          # or minor / major / an explicit x.y.z
```

`pnpm release` prints the plan and asks for confirmation before writing anything; `--dry-run`
prints the plan only. It then:

1. refuses to run when the worktree is dirty, `HEAD` is detached, or `v<next>` already exists
   locally or on `origin`
2. computes the next version with `scripts/version.sh bump <type> --dry-run`
3. runs `pnpm version <next> --no-git-tag-version`, so the `version` lifecycle hook
   (`scripts/version.sh adopt`) writes the number into `VERSION`, increments `BUILD_NUM`, syncs
   every manifest above, and stages the result
4. regenerates the release section of `CHANGELOG.md` from the conventional commits since the
   previous `v*.*.*` tag (`scripts/changelog.mjs`)
5. creates one commit, `chore: release vX.Y.Z`, containing all of it
6. creates the annotated tag `vX.Y.Z`

The tag and the commit are local. Publish them with the explicit flag:

```bash
pnpm release patch --push   # adds git push --follow-tags after the commit and tag
```

or push later with `git push --follow-tags`. Nothing is pushed unless `--push` is given.

Flags: `--dry-run` (plan only), `--yes` (skip the prompt; required without a TTY), `--push`,
`--no-changelog`, `--no-verify` (skip local git hooks for the release commit).

To release an explicit version, pass it instead of a bump type: `pnpm release 2.0.0`.

> The release commit message comes from `message=` in `.npmrc`. It deliberately carries no
> `[skip ci]` marker. GitHub applies skip instructions to every `push` event, including the tag
> push that `Release` listens for, so a skipped release commit would publish nothing.

## Local Version Commands

| Command | Purpose |
| --- | --- |
| `pnpm release <major\|minor\|patch>` | The release entry point: bump, CHANGELOG, commit and tag in one human-driven step. Prints the plan and asks first. |
| `pnpm release <x.y.z>` | Same, targeting an explicit release version. |
| `pnpm release <bump> --push` | Same, then `git push --follow-tags`. |
| `pnpm version <major\|minor\|patch>` | The underlying pnpm-only step: bump, sync, commit and tag. It ignores `.npmrc`'s `message`. |
| `pnpm version <x.y.z>` | Same, targeting an explicit release version. |
| `pnpm version:dry-run` | Print the next patch release version without mutating `VERSION` or manifests. |
| `pnpm version:check` | Verify all synced version surfaces match `VERSION`. |
| `pnpm version:verify-tag v<x.y.z>` | Verify a release tag matches `VERSION` and every manifest. This is what `Release` runs. |
| `pnpm version:dev` | Rewrite `VERSION` as `x.y.z-dev.<build-num>-<hash8>` from the current `HEAD` hash and sync all manifests. |
| `pnpm docker:dev` | Normalize to the current dev version if needed, then build `backend/Dockerfile` locally as `skills-registry:x.y.z-dev.<build-num>-<hash8>`. |
| `pnpm docker:dev -- <docker-registry>` | Normalize to the current dev version if needed, then build `backend/Dockerfile` as `<docker-registry>:x.y.z-dev.<build-num>-<hash8>` without pushing. |
| `pnpm docker:dev -- <docker-registry> --push` | Normalize to the current dev version if needed, then build and push `backend/Dockerfile` as `<docker-registry>:x.y.z-dev.<build-num>-<hash8>`. |
| `bash scripts/version.sh bump patch` | Compute and write the next release version into `VERSION` and all manifests, without touching git. |
| `bash scripts/version.sh sync` | Re-sync package, CLI, local skill, and chart version fields from the `VERSION` entry. |
| `bash scripts/version.sh check` | Verify the repo version surfaces match the `VERSION` entry and that `BUILD_NUM` is valid. |

`scripts/version.sh` never commits, tags, or pushes. Those steps belong to `scripts/release.sh` (through `pnpm version`) and to you.

## Workflow Chain

CI and release are independent; neither triggers the other.

1. `CI` validates pushes to `main` and pull requests.
2. `Release` runs on a `vX.Y.Z` tag push (or a manual dispatch naming an existing tag), verifies the tag against the tagged tree, then publishes Docker, npm, and Helm in parallel.

## GitHub Actions

### CI

Source: `.github/workflows/ci.yml`

Purpose:

- install dependencies
- run lint and tests on pushes to `main` and on pull requests

CI does not release. A green CI run has no side effects on versions or tags.

### Release

Source: `.github/workflows/release.yml`

Trigger:

- `push` of a tag matching `v*.*.*`
- manual `workflow_dispatch` with `version` set to an existing `vX.Y.Z` tag

Jobs:

- `verify`: resolve the release tag, check out `refs/tags/<tag>`, and run `scripts/version.sh verify-tag <tag>`. It publishes the resolved `tag` and `version` as job outputs.
- `docker`: build and push `ghcr.io/zlink-cloudtech/skills-registry:<version>` and `:latest`
- `npm`: build and publish `@zlink-cloudtech/skillkit` to npmjs.com and create (or update) the GitHub Release
- `helm`: lint, package, and push the Helm chart to OCI
- `skills`: build the CLI, then `scripts/publish-skills.sh` publishes every `skills/<name>/` to the skillkit registry (secrets `SKILLKIT_REGISTRY` and `SKILLKIT_TOKEN`; publishing is skipped when the token is empty)

The publish jobs run in parallel, all gated on `verify`, and all build from the verified tag ref rather than from a branch.

Guarantees:

- the workflow never creates a tag, never bumps a version, and never pushes to the repository
- a tag whose tree declares a different version fails in `verify`, before anything is published
- a manual dispatch naming a tag that does not exist fails at checkout
- re-running a release updates the existing GitHub Release instead of failing

Publishing to npmjs.com requires the repository secret `NPM_TOKEN` (an npm granular access token
with publish rights for `@zlink-cloudtech/skillkit`). The job does not use GitHub Packages
credentials, and the package is published with `access: public` via `cli/package.json#publishConfig`.

## Manual Release Paths

### Local dry run

```bash
pnpm test
pnpm version:check
pnpm release patch --dry-run
git status --short   # must be empty before pnpm release
```

### Re-publishing an existing tag

Run the `Release` workflow from the Actions tab and set `version` to the existing tag, for example `v1.2.3`. Use this to retry a release whose publish step failed.

The tag must already exist. This input selects what to publish; it never creates a tag. To release a new version, go through `pnpm release` (add `--push` to publish).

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

## Troubleshooting

### `pnpm release` refuses to run

The release stops before writing anything when:

- the worktree is dirty: commit or stash your changes first
- `HEAD` is detached: check out the branch you want to tag
- `v<next>` already exists locally or on `origin`: delete the stale tag or release a different version
- there is no TTY and `--yes` was not passed: add `--yes` for non-interactive use

`pnpm release <bump> --dry-run` performs the same checks and prints the plan without mutating
`VERSION`, `CHANGELOG.md`, the commit or the tag.

### `version:check` fails locally

Run:

```bash
pnpm version:check
```

Then inspect the `VERSION` and `BUILD_NUM` entries, `package.json`, the package manifests, `cli/src/index.ts`, `skills.local/skillkit-update-protocol-guide/SKILL.md`, and `charts/skills-registry/Chart.yaml` for drift. `bash scripts/version.sh sync` rewrites every surface from `VERSION`.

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

### Release fails in `verify`

The tag disagrees with the tree it points at, or the tag does not exist.

- `tag/version mismatch`: the tagged commit declares a different `VERSION`. Delete the bad tag and re-tag through `pnpm release`.
- a failing checkout step: the tag was never pushed. Run `git push --follow-tags`.
- a manifest listed as `✗`: that commit was tagged with drifted manifests. Fix with `bash scripts/version.sh sync`, then release again.

### A tag was pushed but nothing published

Check that the release commit message carries no `[skip ci]`, `[ci skip]`, `[no ci]`, `[skip actions]`, or `[actions skip]` marker. GitHub applies those to the tag push as well, which suppresses `Release` entirely. The repo `.npmrc` pins the message format that avoids this.

## Environment Notes

- GitHub Actions uses `GITHUB_TOKEN`; the release flow needs no personal access token, because no workflow pushes commits or tags.
- `secrets.NPM_TOKEN` is the one exception: the **npm** job needs it to publish to npmjs.com. Without it (or with an expired token) that step fails with `E401 Unauthorized`.
- The repository scripts assume a Bash + GNU `sed` environment, which matches the current Linux CI baseline.

## See Also

- [Development Guide](./dev.md) — local setup, hooks, and common commands
- [Architecture](./architecture.md) — system design and storage behavior
- [AGENTS.md](../AGENTS.md) — repository conventions and implementation notes
