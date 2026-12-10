# AGENTS.md — Agent Skills Platform

Technical reference for AI agents working on this monorepo.

---

## Project Overview

**Agent Skills Platform** consists of two publishable packages:

| Package | Name | Description |
|---------|------|-------------|
| `cli/` | `@zlink-cloudtech/skillkit` | CLI for downloading, publishing, and managing skills |
| `backend/` | `@zlink-cloudtech/skills-registry` | REST API registry server for storing and serving skill packages |
| `tests/` | `@zlink-cloudtech/skillkit-tests` | Integration tests (Vitest) for all user stories |

---

## Technology Stack

| Category | Choice | Version |
|----------|--------|---------|
| Language | TypeScript | 5.x |
| Runtime | Node.js | ≥20.0.0 |
| Package manager | pnpm | ≥9.0.0 (workspace mode) |
| HTTP server | Express | ^4.19 |
| File upload | multer | ^1.4.5-lts |
| CLI framework | Commander.js | ^12 |
| Interactive prompts | @inquirer/prompts | ^3 (ESM-native) |
| ASCII art rendering | figlet | ^1.7 |
| Terminal color | chalk | ^5 (ESM) |
| Tar packaging | tar | ^7 |
| Test framework | Vitest | ^1.6 |

---

## Repository Structure

```
agent-skills/
├── pnpm-workspace.yaml        # workspace: [cli, backend, tests]
├── package.json               # root scripts: build / test / lint / clean
├── tsconfig.base.json         # shared: target ES2022, NodeNext modules, strict
├── .env.example               # env var reference for backend
│
├── backend/                   # @zlink-cloudtech/skills-registry
│   └── src/
│       ├── index.ts           # HTTP server bootstrap (port, SIGTERM)
│       ├── app.ts             # Express app factory (routes, middleware)
│       ├── config.ts          # Runtime config from env vars
│       ├── routes/
│       ├── middleware/
│       ├── services/
│       └── types/
│
├── cli/                       # @zlink-cloudtech/skillkit
│   ├── bin/skillkit.js        # shebang entry point
│   └── src/
│       ├── index.ts           # Commander root, version, command registration
│       ├── commands/          # One file per subcommand
│       ├── lib/               # Shared utilities (no Commander dependencies)
│       └── types/
│
├── skills/                    # Skills for external publishing (published to registry)
│   └── <author>/<name>/       # SKILL.md (with frontmatter) + assets
│
├── skills.local/              # Project-internal skills (not published to the registry)
│   └── <skill-name>/          # SKILL.md (with frontmatter) + assets; used by agents working on this repo
│
├── charts/                    # Kubernetes deployment
│   └── skills-registry/       # Helm chart (see charts/skills-registry/README.md)
│
└── tests/                     # Integration tests
    ├── vitest.config.ts
    ├── fixtures/mock-skill/   # SKILL.md (with frontmatter) test fixture
    ├── helpers/
    └── integration/
```

---

## Key Conventions

### SKILL.md Frontmatter

SKILL.md is the single source of truth for skill metadata. The YAML frontmatter contains:

```yaml
---
name: "<skill-name>"             # required, plain slug
description: "..."               # required
license: "MIT"                   # required
metadata:                        # everything else lives here
  organization: "<organization>" # optional owner/namespace for published refs
  author: "<author>"             # required
  version: "1.0.0"               # required, semver
  homepage: "https://..."        # required: absolute http(s) URL for the skill/project
  tags: []                       # optional
  files: []                      # optional: explicit file inclusion list
  draft: true                    # optional: CLI prompts for confirmation before publishing
---
```

Only `name`, `description`, and `license` are allowed at the top level; all other fields live
under `metadata`. `metadata.homepage` is required: `skillkit publish` and the registry reject
manifests that omit it, and the value must be an absolute `http` or `https` URL.

**Legacy flat manifests** (fields such as `version` or `author` at the top level) are still read
for backward compatibility so previously published versions keep installing. New and updated
skills must use the nested form; `skillkit publish` prints a deprecation warning when it detects
the legacy layout. Writers (`skillkit init`, registry storage) only emit the nested form.

Published skill refs are derived as `<organization>/<name>` when `organization` is present, otherwise `<author>/<name>`.

### Skill Ref Format

CLI accepts `<author>/<name>[@version]`. Parsed by `cli/src/types/index.ts#parseRef()`.

### Agent Install Paths (FR-003)

| `--agent` | Install prefix |
|-----------|---------------|
| `copilot` (default) | `.github/skills/<name>/` |
| `claude` | `.claude/skills/<name>/` |
| `roo` | `.roo/skills/<name>/` |
| `costrict` | `.roo/skills/<name>/` _(alias for `roo`)_ |
| `hermes` | `.hermes/skills/<author>/<name>/` (global: `~/.hermes/skills/<author>/<name>/`) |

`--output <path>` always overrides `--agent` (resolved in `agent-paths.ts#resolveSkillsBase`).

**Agent Aliases:** `costrict` is an alias for `roo` — they share the same install paths and
all underlying behavior. New aliases are declared in `AGENT_ALIASES` in `agent-paths.ts`
without duplicating path entries. Add future aliases there.

Each skills base directory contains a `.skillkit-meta.json` that tracks installed skills:

```json
{
  "version": 1,
  "skills": {
    "mcp-builder": {
      "ref": "anthropics/mcp-builder",
      "version": "1.2.0",
      "installedAt": "2026-03-24T13:52:00Z"
    },
    "my-tool": {
      "ref": "local:my-tool",
      "version": "0.1.0",
      "installedAt": "2026-04-09T10:00:00Z",
      "source": "local",
      "localPath": "skills.local/my-tool"
    }
  }
}
```

**Optional fields for local skills:**

| Field | Type | Description |
|-------|------|-------------|
| `source` | `"registry" \| "local"` | How the skill was installed. Omitted for registry skills (backwards-compatible); explicitly `"local"` for skills installed from `skills.local/`. |
| `localPath` | `string` | Relative path from the project root to the local skill source directory (e.g. `"skills.local/my-tool"`). Only present when `source` is `"local"`. Used by `skillkit installed` to detect if the source directory still exists. |

`SKILL.md` is extracted into skill install directories for all agents so the canonical manifest is always present alongside the skill content.

### Version Management (Unified)

**Single Source of Truth:** `VERSION` file (root of repo) contains two keys:

- `VERSION=<version>` where `<version>` is either `x.y.z` or `x.y.z-dev.<build-num>-<hash8>`
- `BUILD_NUM=<non-negative integer>` used to identify and compare dev builds

**Version Cascading:** All versions are driven from `VERSION`:

```
VERSION                        ← source of truth file
  ├── VERSION=0.1.1            ← release or dev runtime version
  └── BUILD_NUM=1000           ← global dev build number
  ↓ (sync via version.sh sync)
├── package.json               ← "version": "0.1.1"  (what `pnpm version` bumps)
├── backend/package.json       ← "version": "0.1.1"
├── cli/package.json           ← "version": "0.1.1"
├── cli/src/index.ts           ← .version("0.1.1")
├── skills.local/skillkit-update-protocol-guide/SKILL.md ← metadata.version
└── charts/skills-registry/Chart.yaml
    ├── version: 0.1.1         ← chart packaging version (same as VERSION)
    └── appVersion: "0.1.1"    ← app version (same as VERSION)
```

**Release Flow:** releases are human-driven. No commit bumps a version or creates a tag;
a developer tags deliberately and the `Release` workflow only publishes that tag.

| Event | Trigger | Action |
|-------|---------|--------|
| push to `main` (`backend/**`, `cli/**`, `charts/**`) | `ci.yml` | lint + test |
| developer runs `pnpm version <major\|minor\|patch>` | local | bump `VERSION` + all manifests → commit `chore: release v<ver>` → tag `v<ver>` |
| developer runs `git push --follow-tags` | local | publishes the release commit and its tag |
| tag `v*.*.*` pushed | `release.yml` → **verify** | check out `refs/tags/<tag>`, run `version.sh verify-tag` (gates every publish job) |
| after **verify** | `release.yml` → **docker** | build + push Docker image (parallel) |
| after **verify** | `release.yml` → **npm** | build + publish `@zlink-cloudtech/skillkit` to npmjs (secret `NPM_TOKEN`) + create GitHub Release (parallel) |
| after **verify** | `release.yml` → **helm** | lint + package + push Helm chart to OCI registry (parallel) |
| manual `workflow_dispatch` with `version: v<x.y.z>` | `release.yml` | re-publish that **existing** tag; never creates one |

**Scripts:**

| Script | Purpose |
|--------|---------|
| `scripts/version.sh adopt` | The root `version` lifecycle hook: adopt the number `pnpm version` wrote into `package.json`, bump `BUILD_NUM`, sync and stage every manifest |
| `scripts/version.sh bump [patch\|minor\|major]` | Compute and write the next version into `VERSION` + manifests; no git side effects |
| `scripts/version.sh verify-tag <tag>` | Fail unless the tag matches `VERSION` and every manifest (run by `release.yml`) |
| `scripts/version.sh sync` | Read `VERSION`, write to all manifest files (no commit) |
| `scripts/version.sh check` | Verify all manifests match `VERSION` |

`scripts/version.sh` never commits, tags, or pushes: `pnpm version` owns the commit and the tag.

**No PAT required:** the human pushes the tag, so no workflow needs to push commits or tags.
`GITHUB_TOKEN` is sufficient for the whole release flow.

**No `[skip ci]` in the release commit:** GitHub applies skip instructions to every `push`
event, including the tag push that `Release` listens for. The release commit message is
pinned in the root `.npmrc` (`message=chore: release v%s`) and must stay marker-free.

**`secrets.NPM_TOKEN` required for npm publishing:** the **npm** job authenticates to npmjs.com with a
granular npm access token stored as the repository secret `NPM_TOKEN`; it must be allowed to publish
`@zlink-cloudtech/skillkit` (the `@zlink-cloudtech` scope must exist on npmjs.com). GitHub Packages
credentials (`GITHUB_TOKEN` with `packages: write`) are no longer used for npm distribution.

**Verification:** `version.sh check` ensures `VERSION` matches every synced surface;
`version.sh verify-tag <tag>` additionally ensures the tag agrees with them.

### Backend Storage Layout

```
backend/storage/skills/
└── <namespace>/
    └── <name>/
        └── <version>/
            ├── SKILL.md      # manifest (metadata.sha256 + metadata.publishedAt)
            └── skill.tgz     # tarball
```

### Configuration Priority

```
SKILLKIT_TOKEN          env var  >  ~/.skillkitrc.json token         >  (error)
SKILLKIT_REGISTRY       env var  >  ~/.skillkitrc.json registry      >  default URL
SKILLKIT_RELEASE_TOKEN  env var  >  ~/.skillkitrc.json releaseToken  >  "" (unauthenticated)
```

**Postinstall bootstrap:** When `@zlink-cloudtech/skillkit` is installed via `npm install`, the
`postinstall` hook (`cli/scripts/postinstall.js`) automatically writes the bundled
`cli/skillkitrc.default.json` to `~/.skillkitrc.json` with mode `600` — **only if the file does
not already exist**. Developers configure `skillkitrc.default.json` (git-tracked) before
publishing to pre-set the default `registry`, `checkUpdates`, and `updateProtocol` values.
Subsequent `skillkit config` commands merge into this file as usual.

`~/.skillkitrc.json` is written with mode `600`.

### Authentication Model

- `POST /skills` — always requires `Authorization: Bearer <token>` (validated against `REGISTRY_TOKEN` env var)
- `DELETE /skills/:author/:name/:version` — always requires `Authorization: Bearer <token>`
- `GET` endpoints — auth skipped when `REGISTRY_PUBLIC_READ=true` (default); require token when `false`

### CLI Commands (skillkit)

| Command | Description |
|---------|-------------|
| `skillkit download [<ref>] [--agent] [--output] [--force]` | Download and install a skill; omit `<ref>` to enter interactive mode (ASCII header + agent-select + multi-select catalog + review + confirm) |
| `skillkit list [--search]` | List skills in the registry |
| `skillkit show <ref>` | Show skill versions and metadata |
| `skillkit publish <dir>` | Package and publish a skill |
| `skillkit unpublish <ref> --force` | Delete a specific published skill version from the registry; `<ref>` must include `@version`; `--force` required |
| `skillkit init <dir> [--force]` | Scaffold a new skill project (creates `SKILL.md` with frontmatter; prompts before overwriting, skipped with `--force`) |
| `skillkit config set-token <token>` | Persist publish token to `~/.skillkitrc.json` |
| `skillkit config set-registry <url>` | Persist registry URL to `~/.skillkitrc.json` |
| `skillkit config set-release-token <token>` | Persist GitHub Releases bearer token to `~/.skillkitrc.json` (for private repos) |
| `skillkit config set-update-check <true\|false>` | Enable or disable the automatic update check |
| `skillkit config set-update-protocol <protocol>` | Set the update-checker protocol plugin (default: `github-release`) |
| `skillkit sync [--config] [--force]` | Batch install all skills from `.skillkit.yaml` (FR-020 to FR-022) |
| `skillkit sync init [--force]` | Create a `.skillkit.yaml` template in the current directory (FR-023) |
| `skillkit add <ref> [--agent] [--config]` | Add (or update) a skill dependency in `.skillkit.yaml`; also accepts `local:<name>` prefix (`skillkit add local:my-tool`) to add a project-local skill — validates that `skills.local/<name>/` exists and has a valid `SKILL.md` frontmatter before writing |
| `skillkit installed [--agent] [--output]` | List locally installed skills from `.skillkit-meta.json` |
| `skillkit completion [bash\|zsh\|fish\|powershell]` | Output shell completion script (default: bash) |

### Registry Routes

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/skills` | Optional* | List all skills; `?search=` for name/tag filter |
| `POST` | `/skills` | **Required** | Upload a new skill version (multipart, 10 MB max) |
| `DELETE` | `/skills/:author/:name/:version` | **Required** | Delete a specific skill version |
| `GET` | `/skills/:author/:name` | Optional* | List all versions (semver-descending) |
| `GET` | `/skills/:author/:name/:version` | Optional* | Get version metadata + sha256 |
| `GET` | `/skills/:author/:name/:version/download` | Optional* | Stream skill tarball |

*Auth required when `REGISTRY_PUBLIC_READ=false`.

### Integration Tests

| File | Coverage |
|------|----------|
| `tests/integration/download.test.ts` | US1: download + install, agent paths, version resolution |
| `tests/integration/list.test.ts` | US2: list skills, search filter |
| `tests/integration/show.test.ts` | US2: show versions and version metadata |
| `tests/integration/publish-command.test.ts` | US3: publish, auth, duplicate version rejection |
| `tests/integration/init.test.ts` | US4: scaffold new skill project |
| `tests/integration/config.test.ts` | US5: set-token, set-registry, env var override |
| `tests/integration/sync.test.ts` | US6: batch install, version pinning, partial failure, sync init |
| `tests/integration/installed.test.ts` | US7: list locally installed skills, agent/output paths, empty state |
| `tests/integration/completion.test.ts` | shell completion script generation (bash, zsh, fish, default, error) |
| `tests/integration/update-checker-plugin.test.ts` | update-checker plugin framework, protocol dispatch, config set-update-protocol |
| `tests/integration/frontmatter-metadata.test.ts` | nested `metadata` parsing, legacy flat compatibility, tags precedence, draft rewrite helpers |

---

## CI/CD & Deployment

| Artifact | Description |
|----------|-------------|
| `.github/workflows/ci.yml` | **validate** job: lint + test on every push to `main` and every PR targeting `main` |
| `.github/workflows/release.yml` | The whole release pipeline, on semver tag push or a manual dispatch naming an existing tag. **verify** gates it (checks out `refs/tags/<tag>` and runs `version.sh verify-tag`), then three parallel jobs build from that verified ref — **docker** (build + push image to GHCR), **npm** (build + publish CLI to npmjs + create GitHub Release), **helm** (lint + package + push chart to OCI). It never bumps a version, creates a tag, or pushes. |
| `.github/actions/setup-pnpm/action.yml` | Composite action: `setup-node` + `pnpm/action-setup` + `pnpm install --frozen-lockfile`; used by all workflow jobs that need workspace deps |
| `charts/skills-registry/` | Helm chart for Kubernetes; install with `helm install <name> ./charts/skills-registry --set auth.token=<token>` |
| `backend/Dockerfile` | Multi-stage build; production image runs as non-root (UID 1000) on port 3000 |

### Git Hooks (local, optional)

| Hook | Checks | Speed | Install |
|------|--------|-------|---------|
| `pre-commit` | tsc + eslint + prettier + markdown + check-versions | ~10s | `pnpm setup-hooks` |
| `pre-push` | build + integration tests | ~40–80s | `pnpm setup-hooks` |

CI enforces the full suite regardless of local hooks.

> **IMPORTANT — Lint sync rule:** `scripts/pre-commit.sh` runs **all** lint scripts
> defined in the root `package.json`. Whenever a lint script is **added or removed**
> from `package.json` (i.e. any script matching the `lint:*` pattern), the
> `pre-commit.sh` file **must be updated in the same commit** to add or remove the
> corresponding step. The two sources of truth are:
>
> | `package.json` script | `pre-commit.sh` step |
> |-----------------------|----------------------|
> | `pnpm lint` | TypeScript type-check (`tsc --noEmit`) for all sub-packages |
> | `pnpm lint:eslint` | ESLint code quality check |
> | `pnpm lint:prettier` | Prettier format check |
> | `pnpm lint:md` | Markdown lint (`markdownlint-cli2`) |
**IMPORTANT — Shell completion sync rule:** `cli/src/commands/completion.ts` contains
the embedded bash, zsh, and fish completion scripts. Whenever a CLI command or option
is **added, removed, or renamed**, the completion scripts **must be updated in the same
commit**. The three sources of truth are:

| Change | What to update in `completion.ts` |
|--------|-----------------------------------|
| New subcommand added | Add to `commands` variable (bash), `_describe` list (zsh), `complete … -a <cmd>` lines (fish) |
| New option on a subcommand | Add to the `case` block for that subcommand (bash), `_arguments` list (zsh), `complete … -l <opt>` lines (fish); if the option takes a value, also handle `prev` matching (bash) |
| Option removed or renamed | Remove/rename in all three shell blocks and update `_filter_used_options` (bash) / `__fish_option_seen` guards (fish) |
| Subcommand removed | Remove its `case` entry (bash), `args` block (zsh), and all `complete … __fish_seen_subcommand_from` lines (fish) |

Always add or update the corresponding test in `tests/integration/completion.test.ts`
to assert the new flag/command is present in all affected shell scripts.

**IMPORTANT — skillkit-guide skill sync rule:** `skills/zlink-cloudtech/skillkit-guide/`
contains user-facing documentation for the CLI in skill form. Whenever a CLI command,
subcommand option, config field, or environment variable is **added, removed, or renamed**,
the following files in that skill **must be updated in the same commit**:

| Change | What to update in `skillkit-guide/` |
|--------|-------------------------------------|
| New subcommand added | Add to the workflow section in `SKILL.md` and add a full entry in `references/cli-commands.md` |
| New `config` subcommand | Add entry in `references/cli-commands.md` under the `config` section |
| New config field in `~/.skillkitrc.json` | Add to the config fields table in `references/configuration.md` |
| New environment variable | Add to the env vars table in `references/configuration.md` and the list in `SKILL.md` |
| Command/option removed or renamed | Remove/update in `SKILL.md`, `references/cli-commands.md`, and `references/configuration.md` |
| New behavioral feature (e.g. plugin framework) | Add a prose section in `references/configuration.md` explaining usage |

**IMPORTANT — skillkit-update-protocol-guide skill sync rule:** `skills.local/skillkit-update-protocol-guide/`
contains developer-facing guidance for building custom update-checker protocol plugins. Update this skill
whenever the plugin API changes:

| Change | What to update in `skillkit-update-protocol-guide/` |
|--------|------------------------------------------------------|
| `UpdateCheckerPlugin` or `UpdateCheckerContext` interface modified | Update the interface tables and code examples in `SKILL.md` |
| `registerUpdateChecker` / `getUpdateChecker` / `listUpdateCheckerProtocols` signature changed | Update the Registry API Reference table in `SKILL.md` |
| New built-in protocol added (e.g. `npm-registry`) | Add a reference file under `references/` and link from `SKILL.md` |
| Built-in `github-release` protocol behaviour changed | Update `references/github-release.md` |
| Plugin key lookup rules changed (e.g. case sensitivity) | Update the Key Design Rules list in `SKILL.md` |

**IMPORTANT — skill-creator skill sync rule:** `skills/anthropics/skill-creator/`
contains the reusable workflow and guardrails for creating and updating skills. Whenever
this repository's skill conventions, required metadata, packaging rules, testing expectations,
or bundled-resource guidance change, the following files in that skill **must be updated in the same commit**:

| Convention change | What to update in `skill-creator/` |
|-------------------|------------------------------------|
| Frontmatter or required metadata changed | Update the metadata guidance and examples in `SKILL.md`, `scripts/check_metadata.py` / `scripts/quick_validate.py` when the gate must enforce the rule, and the TypeScript mirror `tests/helpers/skill-gate.ts` |
| Skill creation or update workflow changed | Update the creation/update process in `SKILL.md` |
| Resource organization guidance changed (`scripts/`, `references/`, `assets/`) | Update the structure guidance in `SKILL.md` |
| Testing or packaging expectations changed | Update the testing/packaging sections in `SKILL.md` and any affected helper scripts |
| New validation rule added for skills | Update `SKILL.md`, add or adjust deterministic checks under `scripts/` when the rule can be enforced automatically, and mirror the rule in `tests/helpers/skill-gate.ts` |

**Why the mirror exists:** `tests/helpers/skill-gate.ts` implements the same authoring and
metadata gates in TypeScript (over `js-yaml`, the parser the CLI and registry use), so `pnpm test`
never requires Python. The Python helpers under `scripts/` remain the copy that ships with the
skill, and `tests/skills/skill-creator.test.ts` runs smoke plus parity checks against them
whenever `python3` is available — which CI guarantees via `actions/setup-python`. Keep the two
implementations in step; the parity test fails on any verdict mismatch.

**IMPORTANT — Skill version bump rule:** Whenever any skill under `skills/` or `skills.local/` is
modified, its `version` field in SKILL.md frontmatter **must be incremented in the same commit** according
to the following policy:

| Change type | Version segment to bump |
|-------------|------------------------|
| Bug fix, typo, wording correction, minor clarification | **patch** (e.g. `1.0.0` → `1.0.1`) |
| New content, new section, new reference file, new capability | **minor** (e.g. `1.0.1` → `1.1.0`) |
| Breaking restructure or removal of content | **major** — bump manually by the author |

Use semantic versioning (`x.y.z`). Never leave `version` unchanged when the skill content changes.

---

## Common Commands

```bash
# Install all workspace dependencies
pnpm install

# Build all packages
pnpm build

# Run all integration tests
pnpm test

# Type-check without emitting
pnpm lint

# Start registry server (dev mode)
cd backend && pnpm dev

# Run CLI from source
cd cli && npx tsx src/index.ts <command>
```

---

## Environment Variables

| Variable | Package | Default | Description |
|----------|---------|---------|-------------|
| `REGISTRY_TOKEN` | backend | — | Required for publish auth |
| `REGISTRY_PUBLIC_READ` | backend | `true` | `false` = all endpoints require auth |
| `STORAGE_DIR` | backend | `./storage/skills` | Skill file storage directory |
| `PORT` | backend | `3000` | HTTP server port |
| `SKILLKIT_TOKEN` | cli | — | Overrides `~/.skillkitrc.json` token |
| `SKILLKIT_REGISTRY` | cli | — | Overrides `~/.skillkitrc.json` registry URL |
| `SKILLKIT_RELEASE_TOKEN` | cli | — | GitHub Releases API bearer token; overrides `~/.skillkitrc.json` releaseToken (for private repos) |
| `SKILLKIT_NPM_REGISTRY` | cli | `https://registry.npmjs.org` | Base URL for the `npm-registry` update-checker protocol (supports Verdaccio and other npm-compatible registries) |

---

## Document Sync

<!-- AGENTS_MD_COMMIT: 933c1df -->

This document was last reviewed and synchronized with commit `2026-03-30` (auto-update-check feature).

To update this document after code changes, run:

```bash
# Review what changed since the last sync point
git --no-pager log --oneline <AGENTS_MD_COMMIT>..HEAD

# After updating AGENTS.md, record the new HEAD commit:
# Edit the AGENTS_MD_COMMIT marker above with the new commit SHA.
```

When contributing significant changes (new commands, routes, env vars, structural changes),
update the relevant sections in this file and bump the `AGENTS_MD_COMMIT` marker to the new HEAD commit.
