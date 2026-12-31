# AGENTS.md — Agent Skills Platform

Working rules for AI agents in this monorepo. This file lists what is not obvious from the code:
constraints, sync obligations and where the authoritative details live. When this file and the
code disagree, the code wins; fix this file in the same change.

## Project Overview

| Path | Package | Published | Role |
|------|---------|-----------|------|
| `cli/` | `@zlink-cloudtech/skillkit` | npmjs | `skillkit` CLI: download, publish, manage skills |
| `backend/` | `@zlink-cloudtech/skills-registry` | Docker image + Helm chart | REST registry that stores and serves skill tarballs |
| `tests/` | `@zlink-cloudtech/skillkit-tests` | no | Vitest integration tests for CLI, backend, release and brand tooling |

Other top-level paths:

| Path | Purpose |
|------|---------|
| `skills/skillkit-guide/` | User guide for the CLI, published as `zlink-cloudtech/skillkit-guide` |
| `skills.local/skillkit-update-protocol-guide/` | Guide for writing update-checker protocol plugins (not published) |
| `charts/skills-registry/` | Helm chart for the registry |
| `sandbox/` | Docker / kind sandbox with the CLI preinstalled (`pnpm sandbox*`, see `sandbox/README.md`) |
| `scripts/` | `version.sh`, brand tooling, git hooks, `publish-skills.sh` |
| `brand.config.yaml`, `brand-inventory.yaml` | Brand profiles and the files they rewrite (see `docs/brand-configuration.md`) |
| `docs/` | Human docs; `docs/adr/` holds architecture decisions |

Publishable skill content lives in the separate `dev-skills` repository, which owns skill
authoring gates, skill version bumps and the `push-skills` publisher. Change those there.
Only the two skills above stay here because they document this codebase.

Stack: TypeScript 5 (strict, ES2022, NodeNext, ESM), Node.js ≥ 20, pnpm ≥ 9 workspace,
Express + multer, Commander, Vitest. Exact versions are in each `package.json`.

## Common Commands

```bash
pnpm install                              # install workspace deps
pnpm build                                # build backend + cli, type-check tests
pnpm test                                 # all Vitest suites (needs a built backend)
pnpm lint:all                             # tsc + eslint + prettier + markdownlint
pnpm release <patch|minor|major>          # bump, CHANGELOG, commit and tag in one step
pnpm version:check                        # VERSION matches every manifest
pnpm brand:check                          # brand governance check (also run in CI)
pnpm setup-hooks                          # install pre-commit / pre-push hooks

cd backend && pnpm dev                    # run the registry locally
cd cli && npx tsx src/index.ts <command>  # run the CLI from source
```

Hooks: `pre-commit` runs type-check, eslint, prettier, markdownlint and `version.sh check`;
`pre-push` runs build and integration tests. CI runs everything regardless of local hooks.

## Engineering Rules

- **Package isolation.** `cli/` may import types from `backend/` (`import type`) but never runtime
  code (ADR-005). Shared runtime logic goes in its own package.
- **Tests first.** New behaviour and bug fixes get an integration test in `tests/integration/`
  that fails before the change. Test against the public contract: CLI output or HTTP responses.
- **CLI behaviour.** Success output on stdout, errors on stderr, non-zero exit code on failure.
  Error messages say how to fix the problem (missing token, version conflict, unreachable registry).
- **Secrets.** Tokens never appear in logs, stdout or error messages. `~/.skillkitrc.json` is
  written with mode `600`. Environment variables override the config file.
- **Immutable versions.** The registry rejects re-uploading an existing version with `409`.
- **Brand identifiers.** Do not hard-code values from `brand.config.yaml` (org, npm scope, package
  names, repo URL, image, chart registry). If a file must contain one, register it in
  `brand-inventory.yaml` in the same commit; `pnpm brand:check` fails otherwise.

## Commits

Write commit messages (subject and body) in English, using the `<type>: <subject>` format.

## Same-Commit Sync Obligations

### CLI command or option added, removed or renamed

Update all of these in the same commit:

1. `cli/src/commands/completion.ts`: bash `commands` / `case` blocks (and `prev` handling for
   options with values), zsh `_describe` / `_arguments`, fish `complete` lines and
   `_filter_used_options` / `__fish_option_seen` guards.
2. `tests/integration/completion.test.ts`: assert the change in every affected shell.
3. `skills/skillkit-guide/`:
   - new or changed command or option: `SKILL.md` workflow section and `references/cli-commands.md`;
   - new config field in `~/.skillkitrc.json`: `references/configuration.md` fields table;
   - new environment variable: `references/configuration.md` and the list in `SKILL.md`;
   - new behaviour (for example a plugin framework): a prose section in `references/configuration.md`.

### Update-checker plugin API changed

Update `skills.local/skillkit-update-protocol-guide/` when any of these change:
`UpdateCheckerPlugin` / `UpdateCheckerContext`, `registerUpdateChecker` / `getUpdateChecker` /
`listUpdateCheckerProtocols`, built-in protocols (`references/<protocol>.md`), or plugin key
lookup rules.

### `lint:*` script added or removed in root `package.json`

Add or remove the matching step in `scripts/pre-commit.sh`.

### Release command behaviour changed

Update `scripts/release.sh` and `scripts/changelog.mjs` together with the Versioning section
above, `docs/ci-cd.md`, and `tests/integration/release-command.test.ts`.

## Versioning and Release

`VERSION` is the only source of truth (`VERSION=x.y.z` or `x.y.z-dev.<n>-<hash8>`, plus
`BUILD_NUM`). `scripts/version.sh sync` writes it to: root, `backend/` and `cli/` `package.json`,
`.version()` in `cli/src/index.ts`, `metadata.version` of both in-repo skills, and `version` /
`appVersion` in `charts/skills-registry/Chart.yaml`.

- **Never edit any of those version fields by hand**, including the two skills' `metadata.version`.
  `version.sh check` (pre-commit and CI) fails if they drift.
- **Releases are human actions. Agents do not bump release versions, create tags or push.**
  A developer runs `pnpm release <patch|minor|major>` on a clean tree. It is the one-command
  release: preflight (clean worktree, attached branch, tag absent), next version from
  `version.sh bump --dry-run`, `pnpm version <ver> --no-git-tag-version` so the `version` hook
  runs `version.sh adopt`, `CHANGELOG.md` regeneration from conventional commits, one
  `chore: release v<ver>` commit, and the annotated `v<ver>` tag. It prints the plan and asks
  before writing; `--dry-run` only prints. Nothing is pushed unless `--push` is passed
  (`git push --follow-tags`). `pnpm version <bump>` remains the raw pnpm-only step.
- `CHANGELOG.md` is generated by `scripts/changelog.mjs` from the conventional commits since the
  previous `v*.*.*` tag. A re-run rewrites the same release section, so do not hand-edit it.
- The release commit message is pinned in `.npmrc` (`message=`) and must not contain `[skip ci]`:
  GitHub would also skip the tag push that triggers the release. `scripts/release.sh` reads that
  key; bare `pnpm version` ignores it and commits the bare version number.
- `version.sh` never commits, tags or pushes. Its subcommands are `dev`, `adopt`, `bump`, `sync`,
  `check` and `verify-tag <tag>`; run it without arguments for usage.

Workflows in `.github/workflows/`:

| Workflow | Trigger | What it does |
|----------|---------|--------------|
| `ci.yml` | push / PR to `main` touching `backend/`, `cli/`, `charts/`, `tests/`, brand files | type-check, tests, `brand:check` |
| `lint.yml` | push / PR to `main` | markdownlint, yamllint, eslint, prettier |
| `release.yml` | `v*.*.*` tag push, or manual dispatch naming an existing tag | `verify` (`version.sh verify-tag`) gates four parallel jobs: `docker` (GHCR), `npm` (npmjs via `NPM_TOKEN`, plus GitHub Release), `helm` (OCI), `skills` (`publish-skills.sh`) |

## Domain Conventions

### SKILL.md frontmatter

`SKILL.md` is the single source of truth for skill metadata:

```yaml
---
name: "<skill-name>"             # required, plain slug
description: "..."               # required
license: "MIT"                   # required
metadata:                        # every other field lives here
  organization: "<organization>" # optional; namespace of the published ref
  author: "<author>"             # required
  version: "1.0.0"               # required, semver
  homepage: "https://..."        # required, absolute http(s) URL
  tags: []                       # optional
  files: []                      # optional explicit file list
  draft: true                    # optional; publish asks for confirmation
---
```

- Only `name`, `description` and `license` are allowed at the top level.
- Legacy flat manifests (`version`, `author`, ... at top level) are still read so old versions keep
  installing; `skillkit publish` warns on them. Writers (`skillkit init`, registry storage) emit
  only the nested form.
- Parsing lives in `cli/src/lib/skill-frontmatter.ts`.

### Skill refs

- Published ref: `<organization>/<name>`, or `<author>/<name>` when `organization` is absent.
- CLI input: `<namespace>/<name>[@version]` (`parseRef()` in `cli/src/types/index.ts`), or
  `local:<name>` for a skill under `skills.local/<name>/`.

### Install paths

Defined in `cli/src/lib/agent-paths.ts`. `--output` always overrides `--agent`; `--global` uses the
home-directory variant. `hermes` is namespaced (`<base>/<author>/<name>/`). `dsh` installs to
`.agents/skills` locally and to `$DSH_HOME/skills` (default `~/.dsh/skills`) globally; global
paths are resolved per call so `DSH_HOME` is honoured. Add agent aliases
(for example `costrict` → `roo`) to `AGENT_ALIASES` instead of duplicating path entries.
Each skills base directory holds a `.skillkit-meta.json` index (`cli/src/lib/meta-store.ts`);
locally installed skills carry `source: "local"` and `localPath`.

### Registry

- Routes: `backend/src/routes/` (full reference in `docs/api-reference.md`).
- `POST /skills` and `DELETE /skills/:author/:name/:version` always need
  `Authorization: Bearer <SKILLREG_TOKEN>`. `GET` routes are public unless `SKILLREG_PUBLIC_READ=false`.
- Storage: `<SKILLREG_STORAGE_DIR>/<namespace>/<name>/<version>/{SKILL.md,skill.tgz}`. Upstream cache: `<SKILLREG_STORAGE_DIR>/.upstreams/<id>/<namespace>/<name>/<version>/`, addressed as `<id>:<namespace>/<name>`.
- Optional read-only upstreams are configured through `SKILLREG_UPSTREAMS_CONFIG`; adapter protocol and registration live in `backend/src/upstreams/`, and synchronization in `backend/src/services/upstream-sync.ts`.

## Where to Find Details

| Topic | Authoritative source |
|-------|----------------------|
| CLI commands and options | `cli/src/commands/*.ts`, `skills/skillkit-guide/references/cli-commands.md` |
| CLI config and env vars | `cli/src/lib/config-file.ts`, `cli/skillkitrc.default.json`, `skills/skillkit-guide/references/configuration.md` |
| Backend env vars | `backend/src/config.ts`, `.env.example` |
| HTTP API | `backend/src/routes/`, `docs/api-reference.md` |
| Tests | `tests/integration/*.test.ts` (one file per feature) |
| Architecture decisions | `docs/adr/` |
| Brand tooling | `docs/brand-configuration.md` |
| Release command | `scripts/release.sh`, `scripts/changelog.mjs` |
| CI/CD | `.github/workflows/`, `docs/ci-cd.md` |
