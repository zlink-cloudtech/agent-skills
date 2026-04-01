# Skillkit Configuration Guide

## Authentication for GitHub Package Registry

The CLI is published to **GitHub Package Registry** under `@zlink-cloudtech`. You must authenticate to install it.

### Step 1 — Generate a GitHub Token

1. Go to [github.com/settings/tokens](https://github.com/settings/tokens) → **Generate new token (classic)**
2. Enable the **`read:packages`** scope
3. Copy the token (starts with `ghp_`)

### Step 2 — Configure npm/pnpm

```bash
# Route @zlink-cloudtech packages through GitHub Package Registry
npm config set @zlink-cloudtech:registry https://npm.pkg.github.com
npm config set //npm.pkg.github.com/:_authToken <your-ghp-token>
```

For pnpm, add to `~/.npmrc`:
```ini
@zlink-cloudtech:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=<your-ghp-token>
```

> [!IMPORTANT]
> Do **not** use `--registry=https://npm.pkg.github.com` on the install command — that routes all packages through GitHub's registry, causing 404 errors for public npm packages.

### Step 3 — Install CLI

```bash
npm install -g @zlink-cloudtech/skillkit@latest
# or
pnpm install -g @zlink-cloudtech/skillkit@latest
```

---

## CLI Configuration (`~/.skillkitrc.json`)

The CLI stores persistent config at `~/.skillkitrc.json` with `600` permissions (owner-only).

```json
{
  "token": "ghp_...",
  "registry": "https://registry.skills.zlink.dev"
}
```

### Set via CLI

```bash
skillkit config set-registry https://registry.skills.zlink.dev
skillkit config set-token ghp_xxxxxxxxxxxxx

# Inspect the current configuration
skillkit config show
```

### Environment Variable Overrides

| Variable | Purpose | Overrides |
|----------|---------|-----------|
| `SKILLKIT_REGISTRY` | Registry URL | `~/.skillkitrc.json` registry |
| `SKILLKIT_TOKEN` | Auth token | `~/.skillkitrc.json` token |
| `SKILLKIT_RELEASE_TOKEN` | GitHub Releases API bearer token | `~/.skillkitrc.json` releaseToken |

**Priority order:** env vars > `~/.skillkitrc.json` > built-in defaults

---

## Automatic Update Check

After each command completes, the CLI checks for a newer version of `@zlink-cloudtech/skillkit` using a pluggable update-checker protocol.

The following fields in `~/.skillkitrc.json` control this behavior:

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `checkUpdates` | `boolean` | `true` | When `false`, the update check is skipped entirely |
| `releaseToken` | `string` | `""` | Bearer token for the release API (required if the repo is private) |
| `updateProtocol` | `string` | `"github-release"` | Protocol plugin used to fetch the latest version |

**Protocol plugins:** The built-in `github-release` protocol queries the GitHub Releases API. Custom protocols can be registered to support other sources (e.g. GitLab, Gitea, npm). See the `zlink-cloudtech/update-checker-plugin-guide` skill for development guidance.

```bash
# Disable update check
skillkit config set-update-check false

# Use a custom protocol plugin
skillkit config set-update-protocol my-custom-protocol

# Authenticate for a private repo
skillkit config set-release-token ghp_xxxxxxxxxxxxx
# or via env var (takes priority):
export SKILLKIT_RELEASE_TOKEN=ghp_xxxxxxxxxxxxx
```

---

## Backend Registry Environment Variables

For self-hosted registry deployments:

| Variable | Default | Purpose |
|----------|---------|---------|
| `REGISTRY_TOKEN` | — | Auth token for uploads (required) |
| `REGISTRY_PUBLIC_READ` | `true` | `false` = auth required for all endpoints |
| `STORAGE_DIR` | `./storage/skills` | Skill storage directory |
| `PORT` | `3000` | HTTP listen port |
