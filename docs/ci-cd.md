# CI/CD Workflows

This document describes the automated workflows for building, testing, and publishing the Agent Skills Platform.

## Version Strategy (Unified Versioning)

All three publishable artifacts share the **same application version** (`x.y.z`).

**Single source of truth:** `VERSION` file at the root of the repository.

```
VERSION                        ← source of truth (e.g., "0.1.1")
  ↓ (sync via version-sync.sh)
├── backend/package.json       ← "version": "0.1.1"
├── cli/package.json           ← "version": "0.1.1"
└── charts/skills-registry/Chart.yaml
    ├── version: 0.1.1
    └── appVersion: "0.1.1"
```

### Version Management Scripts

| Script | Purpose |
|--------|---------|
| `scripts/version-bump.sh [patch\|minor\|major]` | Bump `VERSION`, sync all manifests, commit `[skip ci]`, create and push tag |
| `scripts/version-sync.sh` | Read `VERSION`, update all manifest files (no commit) |
| `scripts/check-versions.sh` | Verify all manifests match `VERSION` |

Run `pnpm check-versions` locally to verify consistency at any time.

---

## Workflow Overview

Three workflows, each with a single clear responsibility:

```
push to main
    │
    ▼
ci.yml: validate (lint + test)
    │  (workflow_run: success)
    ▼
release.yml: release (bump VERSION, push tag v*.*.*)
    │
    │  tag push triggers
    ▼
publish.yml
    ├── docker  — Build & Push Docker Image
    ├── npm     — Build & Publish NPM Package
    └── helm    — Lint & Publish Helm Chart
```

---

## Workflows

### 1. CI (`.github/workflows/ci.yml`)

Code quality gate — runs on every push to `main` and every pull request.

#### Triggers

- **Push to `main`** — paths: `backend/**`, `cli/**`, `charts/**`
- **Pull requests to `main`** — same paths

#### Jobs

**`validate`**
- Type-checks all packages: `pnpm lint`
- Runs integration tests: `pnpm test`

---

### 2. Release (`.github/workflows/release.yml`)

Automates version bumping and tag creation after CI passes on `main`.

#### Triggers

- `workflow_run` — fires when `CI` completes successfully on a `main` push (non-bot actor)

#### Jobs

**`release`**
- Rebases on latest `main` to avoid race conditions
- Runs `scripts/version-bump.sh patch --push-ref main`:
  - Bumps `VERSION`, syncs all manifests
  - Commits with `[skip ci]` to prevent re-triggering
  - Creates and pushes tag `v<version>`

> `secrets.GH_PAT` (PAT with `repo` scope) is required for the pushed tag to automatically trigger the `Publish` workflow. Without it, `Publish` must be triggered manually by re-pushing the tag.

---

### 3. Publish (`.github/workflows/publish.yml`)

Builds and publishes all three release artifacts in parallel on every semver tag.

#### Triggers

- **Push tags** `v*.*.*` — created by the `Release` workflow

#### Jobs (run in parallel)

**`docker` — Build & Push Docker Image**
- Builds multi-platform image (`linux/amd64`, `linux/arm64`)
- Pushes to GitHub Container Registry:
  - `ghcr.io/zlink-cloudtech/skills-registry:<version>`
  - `ghcr.io/zlink-cloudtech/skills-registry:latest`

**`npm` — Build & Publish NPM Package**
- Verifies version consistency: `scripts/check-versions.sh`
- Type-checks and builds CLI
- Publishes `@zlink-cloudtech/skillkit` to GitHub Package Registry
- Creates GitHub Release with installation instructions

**`helm` — Lint & Publish Helm Chart**
- Lints chart: `helm lint charts/skills-registry`
- Packages and pushes to `oci://ghcr.io/zlink-cloudtech/charts`

---

## Environment Variables

| Secret | Required | Purpose |
|--------|----------|---------|
| `GITHUB_TOKEN` | Auto-provided | Docker push, NPM publish, Helm push, GitHub Release |
| `GH_PAT` | Optional (recommended) | Allows bot-pushed tags to re-trigger `Publish` automatically |

---

## Troubleshooting

### Workflow doesn't trigger

Check the path filters. `CI` only runs if `backend/**`, `cli/**`, or `charts/**` changed.

### Publish doesn't trigger after Release

If `secrets.GH_PAT` is not configured, bot-pushed tags will not re-trigger other workflows. Re-push the tag manually:

```bash
git push origin v<version>
```

### Version mismatch in publish job

Run `pnpm check-versions` locally. To fix, update `VERSION` and run:

```bash
bash scripts/version-sync.sh
```

### Tests fail in CI

Run locally first:

```bash
pnpm install
pnpm lint
pnpm test
```

---

## Release Checklist

### Automatic release (triggered by every push to `main`)

1. Push code to `main` → `CI` runs (lint + test)
2. `CI` passes → `Release` bumps `VERSION` patch, commits `[skip ci]`, pushes tag
3. Tag push → `Publish` builds Docker + NPM + Helm in parallel

### Manual release (specific version)

1. Edit `VERSION` file: `echo "1.2.3" > VERSION`
2. Sync manifests: `bash scripts/version-sync.sh`
3. Commit and tag:
   ```bash
   git add VERSION backend/package.json cli/package.json charts/skills-registry/Chart.yaml
   git commit -m "chore: release 1.2.3 [skip ci]"
   git tag v1.2.3
   git push origin main --follow-tags
   ```
4. `Publish` triggers automatically (requires `GH_PAT`) or push the tag manually

---

## See Also

- [Development Guide](./dev.md) — Local build and test commands
- [Technical Reference](../AGENTS.md) — Architecture and conventions

| `backend/package.json` | `version` | `bump-packages.sh` / `sync-packages-to-tag.sh` |
| `charts/skills-registry/Chart.yaml` | `appVersion` | `bump-packages.sh` / `sync-packages-to-tag.sh` |
| `charts/skills-registry/Chart.yaml` | `version` (chart) | `bump-packages.sh` / `sync-packages-to-tag.sh` (bump patch) |

The Helm chart has two version fields:
- **`appVersion`** — always equals the application version (CLI / Backend)
- **`version`** — the chart release version; patch-bumped every time `appVersion` changes

### Version Management Scripts

| Script | Purpose |
|--------|---------|
| `scripts/bump-packages.sh` | Atomically bumps CLI + Backend + Chart.appVersion (patch +1) and bumps Chart.version (patch +1) in a single commit |
| `scripts/sync-packages-to-tag.sh` | Atomically syncs CLI + Backend + Chart.appVersion to a git tag version and bumps Chart.version (patch +1) in a single commit |
| `scripts/check-versions.sh` | Verifies all versions are valid semver and that cli == backend == Chart.appVersion |
| `scripts/bump-version.sh` | Low-level: bumps a single file's patch version (used for chart-only releases) |
| `scripts/sync-version-to-tag.sh` | Low-level: syncs a single file's version to a tag (kept for ad-hoc use) |

Run `pnpm check-versions` locally to verify consistency at any time.

---

## Workflows

### 1. CLI Build, Test & Publish (`.github/workflows/cli-publish.yml`)

Automated build, test, and npm package publishing for the `@zlink-cloudtech/skillkit` CLI tool.

#### Triggers

- **Push to `main`** — Runs build and tests on every commit
- **Pull requests to `main`** — Runs build and tests for validation
- **Version tags** (`v*.*.*`) — Triggers both build+test AND npm publish
- **Smart path filtering** — Only runs when relevant files change:
  - `cli/**` — CLI source code
  - `backend/src/types/**` — Shared types
  - `tests/**` — Integration tests
  - `pnpm-lock.yaml` — Dependency changes
  - Workflow file itself

#### Jobs

**`build-and-test`** (Runs on all triggers)
- ✅ Checks out code
- ✅ Sets up Node.js 20 with pnpm cache
- ✅ Installs dependencies (`--frozen-lockfile`)
- ✅ Type-checks: `pnpm lint`
- ✅ Builds CLI: `pnpm --filter=@zlink-cloudtech/skillkit build`
- ✅ Runs integration tests: `pnpm test`

**`publish-npm`** (Runs ONLY on version tags)
- 🔗 Depends on: `build-and-test` (must pass first)
- ✅ Builds the CLI package
- ✅ Extracts version from git tag (e.g., `v1.2.3` → `1.2.3`)
- ✅ **Validates** that `cli/package.json` version matches the tag (guaranteed by unified versioning)
- ✅ Publishes to GitHub Package Registry
- ✅ Creates GitHub Release with installation instructions

#### How to Publish

See **Release Checklist** at the bottom of this document.

#### NPM Registry

Published to: **GitHub Package Registry**
- Registry URL: `https://npm.pkg.github.com`
- Package: `@zlink-cloudtech/skillkit`
- Installation: `npm install @zlink-cloudtech/skillkit@latest`

---

### 2. Docker Build & Push (`.github/workflows/docker-build.yml`)

Builds and publishes the Docker image for the backend registry server. Also owns **application version management**.

#### Triggers

- Push to `main` (paths: `backend/**`)
- Push of version tags `v*.*.*`
- Pull requests to `main` (paths: `backend/**`)

#### Version Management

| Trigger | What happens |
|---------|-------------|
| Push to `main` | Calls `bump-packages.sh` → patch-bumps CLI, Backend, Chart.appVersion, Chart.version in one commit |
| Push `v*.*.*` tag | Calls `sync-packages-to-tag.sh` → syncs CLI, Backend, Chart.appVersion to tag; bumps Chart.version |
| Pull request | No version changes |

#### Docker Image

- **Registry:** GitHub Container Registry (GHCR)
- **Image:** `ghcr.io/zlink-cloudtech/skills-registry`
- **Tags:** `<version>` + `latest`

---

### 3. Helm Chart Publish (`.github/workflows/chart-publish.yml`)

Packages and pushes the Helm chart to the OCI registry.

#### Triggers

- Push to `main` (paths: `charts/**`, human commits only)
- Push of version tags `v*.*.*` (paths: `charts/**`)
- Pull requests to `main` (paths: `charts/**`)

#### Version Management

| Trigger | What happens |
|---------|-------------|
| Push to `main` (human, chart-only change) | Bumps `Chart.yaml version` patch (template/values change, not app version) |
| Push `v*.*.*` tag | Versions already updated by `docker-build.yml`; workflow just reads and publishes |
| Pull request | No version changes |

**Note:** Bot commits from `docker-build.yml` (which touch `charts/**`) do not re-trigger this workflow's version bump step, preventing double-bumping.

---

## Environment Variables

No secrets need to be manually configured. Workflows use:

- `GITHUB_TOKEN` — Automatically provided by GitHub Actions

---

## Troubleshooting

### Workflow doesn't trigger

Check the path filters. Each workflow only runs if relevant files changed.

### Publish fails with version mismatch

With unified versioning, CLI and Backend versions are bumped together automatically. If you see a mismatch, run:
```bash
pnpm check-versions
```

To manually fix, use `bump-packages.sh` locally:
```bash
bash scripts/bump-packages.sh
```

### Tests fail in CI

Run locally first:
```bash
pnpm install
pnpm lint
pnpm test
```

---

## Release Checklist

### Automatic release (patch bump on every main push)

Every push to `main` that touches `backend/**` automatically:
1. Bumps CLI + Backend + Chart versions together
2. Builds and pushes Docker image
3. The Helm chart is updated in the same commit

### Manual release (specific version via git tag)

1. ✅ Run tests locally: `pnpm test && pnpm check-versions`
2. ✅ Commit any pending changes: `git commit -am "chore: prepare release"`
3. ✅ Create and push a tag: `git tag v1.2.3 && git push origin main && git push origin v1.2.3`
4. ✅ Workflows automatically:
   - Sync CLI + Backend + Chart.appVersion to `1.2.3`, bump Chart.version
   - Build and push Docker image tagged `1.2.3` + `latest`
   - Publish CLI `@zlink-cloudtech/skillkit@1.2.3` to npm
   - Publish Helm chart to OCI registry
5. ✅ Verify: Check GitHub Actions tab and GitHub Releases page

---

## See Also

- [Development Guide](./dev.md) — Local build and test commands
- [Technical Reference](../AGENTS.md) — Architecture and conventions


Automated build, test, and npm package publishing for the `@zlink-cloudtech/skillkit` CLI tool.

#### Triggers

- **Push to `main`** — Runs build and tests on every commit
- **Pull requests to `main`** — Runs build and tests for validation
- **Version tags** (`v*.*.*`) — Triggers both build+test AND npm publish
- **Smart path filtering** — Only runs when relevant files change:
  - `cli/**` — CLI source code
  - `backend/src/types/**` — Shared types
  - `tests/**` — Integration tests
  - `pnpm-lock.yaml` — Dependency changes
  - Workflow file itself

#### Jobs

**`build-and-test`** (Runs on all triggers)
- ✅ Checks out code
- ✅ Sets up Node.js 20 with pnpm cache
- ✅ Installs dependencies (`--frozen-lockfile`)
- ✅ Type-checks: `pnpm lint`
- ✅ Builds CLI: `pnpm --filter=@zlink-cloudtech/skillkit build`
- ✅ Runs integration tests: `pnpm test`

**`publish-npm`** (Runs ONLY on version tags)
- 🔗 Depends on: `build-and-test` (must pass first)
- ✅ Builds the CLI package
- ✅ Extracts version from git tag (e.g., `v1.2.3` → `1.2.3`)
- ✅ **Validates** that `cli/package.json` version matches the tag
- ✅ Publishes to GitHub Package Registry
- ✅ Creates GitHub Release with installation instructions

#### How to Publish

1. **Update version in `cli/package.json`:**
   ```json
   {
     "version": "1.2.3"
   }
   ```

2. **Create and push a git tag:**
   ```bash
   git tag v1.2.3
   git push origin v1.2.3
   ```

3. **Workflow automatically:**
   - Builds the package
   - Runs all tests
   - Publishes to npm
   - Creates a GitHub Release

#### NPM Registry

Published to: **GitHub Package Registry**
- Registry URL: `https://npm.pkg.github.com`
- Package: `@zlink-cloudtech/skillkit`
- Installation: `npm install @zlink-cloudtech/skillkit@latest`

### 2. Docker Build & Push (`.github/workflows/docker-build.yml`)

Builds and publishes Docker image for the backend registry server.

#### Triggers

- Push to `main` or version tags
- Pull requests to `main`

#### Behavior

- **PR:** Builds image, does not push
- **Push to `main`:** Builds and pushes with tag `main`
- **Version tag (`v*.*.*`):** Builds and pushes with semver tags:
  - `1.2.3` (full version)
  - `1.2` (major.minor)
  - `1` (major)
  - `latest`

#### Registry

- **Registry:** GitHub Container Registry (GHCR)
- **Image:** `ghcr.io/zlink-cloudtech/skills-registry`

## Environment Variables

No secrets need to be manually configured. Workflows use:

- `GITHUB_TOKEN` — Automatically provided by GitHub Actions
- Node cache — Automatically managed by `actions/setup-node@v4`

## Troubleshooting

### Workflow doesn't trigger

Check the path filters in `.github/workflows/cli-publish.yml`. The workflow only runs if:
- You're on `main` or a PR to `main`
- AND at least one of these files changed:
  - `cli/**`
  - `backend/src/types/**`
  - `tests/**`
  - `pnpm-lock.yaml`

### Publish fails with version mismatch

The tag must match `cli/package.json` version exactly:
```bash
# If cli/package.json has "version": "1.2.3"
# Then tag must be: v1.2.3
git tag v1.2.3
```

### Tests fail in CI

Run locally first:
```bash
pnpm install
pnpm lint
pnpm test
```

Ensure all tests pass before pushing.

## Release Checklist

1. ✅ Update `cli/package.json` version
2. ✅ Run tests locally: `pnpm test`
3. ✅ Commit changes: `git commit -am "Release v1.2.3"`
4. ✅ Create tag: `git tag v1.2.3`
5. ✅ Push commit and tag: `git push origin main && git push origin v1.2.3`
6. ✅ Watch workflow: Check GitHub Actions tab
7. ✅ Verify release: Check GitHub Releases page

## See Also

- [Development Guide](./dev.md) — Local build and test commands
- [Technical Reference](../AGENTS.md) — Architecture and conventions
