# CI/CD Workflows

This document describes the automated workflows for building, testing, and publishing the Agent Skills Platform.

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
- ✅ Builds CLI: `pnpm --filter=@zlinkcloudtech/skillkit build`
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
