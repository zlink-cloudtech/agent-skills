# Development Guide

This document covers the development workflow, project structure, and technical stack for the Agent Skills Platform monorepo.

---

## Prerequisites

- Node.js ≥20.0.0
- pnpm ≥9.0.0

---

## Common Commands

```bash
# Install all workspace dependencies
pnpm install

# Type checking (no emit)
pnpm lint

# Build all packages
pnpm build

# Run integration tests
pnpm test

# Verify version consistency
pnpm version:check

# Generate a local dev version from the current commit hash
pnpm version:dev

# Build the backend dev image locally using the synchronized dev version tag
pnpm docker:dev

# Build the same dev image with an explicit registry/repository tag without pushing
pnpm docker:dev -- repo.zlinkcloudtech.com/library/skills-registry

# Push the backend dev image to the registry
pnpm docker:dev -- repo.zlinkcloudtech.com/library/skills-registry --push

# Clean build artifacts
pnpm -r clean

# Start backend in watch mode
cd backend && pnpm dev

# Run CLI from source
cd cli && npx tsx src/index.ts <command>
```

---

## Project Structure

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
│       ├── routes/            # API endpoints
│       ├── middleware/        # Auth and request middleware
│       ├── services/          # Business logic (storage)
│       └── types/
│
├── cli/                       # @zlink-cloudtech/skillkit
│   ├── bin/skillkit.js        # Shebang entry point
│   └── src/
│       ├── index.ts           # Commander root, version, command registration
│       ├── commands/          # One file per subcommand
│       └── lib/               # Shared utilities (no Commander dependencies)
│
├── tests/                     # @zlink-cloudtech/skillkit-tests
│   ├── vitest.config.ts
│   ├── fixtures/mock-skill/   # skill.json + SKILL.md test fixture
│   ├── helpers/               # Test utilities and mock server
│   └── integration/           # Integration test suites
│
├── skills/skillkit-guide/     # CLI user guide skill (published as zlink-cloudtech/skillkit-guide)
├── skills.local/              # Internal project skills (not published to registry)
│   └── <author>/<name>/       # Local-only skill definitions
├── charts/skills-registry/    # Helm chart for Kubernetes deployment
└── docs/                      # Project documentation
```

Most publishable skills are authored, validated and published from the separate `dev-skills`
repository. Two skills live here because they document this codebase: `skills/skillkit-guide/`
(the CLI guide, kept in step with the CLI) and `skills.local/skillkit-update-protocol-guide/`
(the plugin authoring guide used by agents working in this repository).

---

## Technical Stack

| Component | Technology | Version |
|-----------|-----------|---------|
| Language | TypeScript | 5.4+ |
| Runtime | Node.js | 20+ |
| Package Manager | pnpm | 9.0+ |
| HTTP Server | Express | ^4.19 |
| File Upload | multer | ^1.4.5-lts |
| CLI Framework | Commander.js | ^12 |
| Terminal Color | chalk | ^5 (ESM) |
| File Packaging | tar | ^7 |
| Testing | Vitest | ^1.6 |

---

## Architecture Overview

The monorepo is organized into three publishable packages:

| Package | Name | Description |
|---------|------|-------------|
| `backend/` | `@zlink-cloudtech/skills-registry` | REST API registry server |
| `cli/` | `@zlink-cloudtech/skillkit` | CLI for managing skills |
| `tests/` | `@zlink-cloudtech/skillkit-tests` | Integration tests (Vitest) |

See [architecture.md](./architecture.md) for system design and C4 diagrams.

---

## Git Hooks

The repo includes git hooks for local quality checks. Hooks are layered by speed:

| Hook | What runs | When | Approx time |
|------|-----------|------|-------------|
| `pre-commit` | `pnpm lint` + `bash scripts/version.sh check` | every `git commit` | ~6s |
| `pre-push` | `pnpm build` + `pnpm test` | every `git push` | ~40–80s |

CI (GitHub Actions) always enforces the full suite regardless of local hooks.

### Versioning notes

- `VERSION` is the repository source of truth file and contains both `VERSION=<version>` and `BUILD_NUM=<n>`.
- Local working tree runtime versions may be either `x.y.z` or `x.y.z-dev.<build-num>-<hash8>`.
- `pnpm version:dev` generates the dev form from the current `HEAD` commit while preserving the current `BUILD_NUM`.
- `pnpm release <major|minor|patch>` is the release entry point: it requires a clean worktree, previews the plan and asks first, bumps every version surface through the `version` lifecycle hook (`scripts/version.sh adopt`), regenerates `CHANGELOG.md` from conventional commits, commits `chore: release v<ver>`, and creates the `v<ver>` tag. Pass `--push` to run `git push --follow-tags`; `--dry-run` only prints the plan.
- `scripts/version.sh` itself never commits, tags, or pushes; tagging is always a human action.
- `pnpm version:verify-tag v<x.y.z>` checks a release tag against `VERSION` and every manifest. The `Release` workflow runs the same check before publishing anything.
- `pnpm docker:dev` first normalizes to the current dev version when needed, then builds the backend image locally as `skills-registry:x.y.z-dev.<build-num>-<hash8>`.
- `pnpm docker:dev -- <docker-registry>` first normalizes to the current dev version when needed, then builds the backend image as `<docker-registry>:x.y.z-dev.<build-num>-<hash8>` without pushing.
- `pnpm docker:dev -- <docker-registry> --push` performs the same build and then pushes that exact image tag.
- `pnpm version:check` verifies that the `VERSION` entry, package manifests, CLI source, local skill manifest, and Chart metadata all match.
- The pre-commit hook still calls `bash scripts/version.sh check` directly; the equivalent manual command is `pnpm version:check`.

### Install hooks

```bash
# Install both pre-commit and pre-push hooks
pnpm setup-hooks

# Overwrite existing hooks without prompting
pnpm setup-hooks -- --force
```

### Skip a hook for one commit/push

```bash
git commit --no-verify   # skip pre-commit
git push   --no-verify   # skip pre-push
```

### Uninstall

```bash
rm .git/hooks/pre-commit
rm .git/hooks/pre-push
```

---

## Integration Tests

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
| `tests/integration/update-command.test.ts` | `skillkit update`: update detection, interactive selection, `--yes`, `--check`, JSON output |
| `tests/integration/skill-update-checker.test.ts` | post-command skill update notice and install-path inference |
| `tests/integration/sandbox-script.test.ts` | `sandbox/sandbox.sh` portability (bash 3.2 / BSD userland, no GNU-only tools) |
| `tests/integration/completion.test.ts` | shell completion script generation (bash, zsh, default, error) |

---

## Backend Storage Layout

```
backend/storage/skills/
└── <author>/
    └── <name>/
        └── <version>/
            ├── skill.json    # manifest
            └── skill.tgz     # tarball
```

---

## Resources

- 📖 **Technical Reference** — [AGENTS.md](../AGENTS.md) — API specs, conventions, auth model
- 🏗️ **Architecture** — [architecture.md](./architecture.md) — System design and C4 diagrams
- 📚 **API Reference** — [api-reference.md](./api-reference.md) — Complete endpoint documentation
- ⚙️ **Configuration** — [configuration.md](./configuration.md) — Environment variables and setup
