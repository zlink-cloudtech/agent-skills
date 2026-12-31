# Configuration Reference — Agent Skills Platform

**Status**: Stable | **Last Updated**: 2026-04-09

---

## Overview

Configuration is split across three layers:
1. **Registry server** — environment variables for the `backend/` process
2. **CLI config file** — `~/.skillkitrc.json` for persisted credentials and registry URL
3. **Project batch-install config** — `.skillkit.yaml` committed to source control

---

## Registry Server Environment Variables

All environment variables owned by the `@zlink-cloudtech/skills-registry` server use the `SKILLREG_` prefix, so they cannot collide with generic platform variables. Upstream credential variable names configured through `tokenEnv` (for example `GITHUB_TOKEN`) are external and keep their own names.

Set these in the environment running the `@zlink-cloudtech/skills-registry` server. Defaults are safe for local development but `SKILLREG_TOKEN` is required before the server will accept uploads.

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `SKILLREG_TOKEN` | — | **Yes** | Bearer token for upload authentication. All `POST /skills` requests must supply this value. |
| `SKILLREG_PUBLIC_READ` | `"true"` | No | When `"true"`, `GET` endpoints are unauthenticated. Set to `"false"` to require a Bearer token on all endpoints. |
| `SKILLREG_STORAGE_DIR` | `"./storage/skills"` | No | Filesystem path where skill tarballs and manifests are stored. Relative paths are resolved from the `backend/` working directory. |
| `SKILLREG_PORT` | `"3000"` | No | TCP port the HTTP server listens on. |

**Example `.env` (see `.env.example` for canonical version):**
```dotenv
SKILLREG_TOKEN=my-secret-token
SKILLREG_PUBLIC_READ=true
SKILLREG_STORAGE_DIR=./storage/skills
SKILLREG_PORT=3000
```

---

## CLI Config File — `~/.skillkitrc.json`

Persisted per-user configuration for the `@zlink-cloudtech/skillkit` CLI. Written and read by `cli/src/lib/config-file.ts`.

**File permissions**: Always written at mode `0o600` to protect credentials.

### Schema

```typescript
interface CliConfig {
  token?: string;         // Bearer token for upload auth
  registry?: string;      // Custom registry base URL
  releaseToken?: string;  // Bearer token for authenticated GitHub Releases API access
  checkUpdates?: boolean; // Enable/disable automatic update check (default: true)
}
```

**Example file:**
```json
{
  "token": "my-secret-token",
  "registry": "https://registry.skills.example.com",
  "releaseToken": "ghp_xxxxxxxxxxxxxxxxxxxx",
  "checkUpdates": true
}
```

### CLI Commands

```bash
# Persist an upload token
skillkit config set-token <token>

# Change the registry URL
skillkit config set-registry <url>

# Save a GitHub Releases bearer token (e.g. for private repositories)
skillkit config set-release-token <token>

# Enable or disable the automatic update check
skillkit config set-update-check false
```

### Resolution Priority

Environment variables always take precedence over the config file:

```
SKILLKIT_TOKEN          env var  >  ~/.skillkitrc.json  token         >  (error on upload)
SKILLKIT_REGISTRY       env var  >  ~/.skillkitrc.json  registry      >  https://registry.skills.zlink.dev
SKILLKIT_RELEASE_TOKEN  env var  >  ~/.skillkitrc.json  releaseToken  >  "" (unauthenticated)
```

| Variable | Override | Description |
|----------|----------|-------------|
| `SKILLKIT_TOKEN` | `token` in config file | Upload token; env var wins |
| `SKILLKIT_REGISTRY` | `registry` in config file | Registry base URL; env var wins |
| `SKILLKIT_RELEASE_TOKEN` | `releaseToken` in config file | GitHub Releases API bearer token; env var wins |
| `DSH_HOME` | — (path resolution only) | DSH configuration root; `dsh` global installs go to `$DSH_HOME/skills`. Defaults to `~/.dsh` |

If no token is configured when `skillkit upload` is run, the CLI exits with a descriptive error and a hint to run `skillkit config set-token`.

### Automatic Update Check

After each command completes, the CLI checks for a newer version of `@zlink-cloudtech/skillkit` using a pluggable update-checker protocol. The behavior is controlled by the following config fields:

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `checkUpdates` | `boolean` | `true` | When `false`, the update check is skipped entirely |
| `releaseToken` | `string` | `""` | Bearer token for the release API (required if the repository is private) |
| `updateProtocol` | `string` | `"github-release"` | Protocol plugin used to fetch the latest version |

**Protocol plugins:** The update check is dispatched through a plugin framework. The built-in
`github-release` protocol queries the GitHub Releases API. Custom protocols can be registered
to support other upstream sources (e.g. GitLab, Gitea, npm). See the `zlink-cloudtech/skillkit-update-protocol-guide` skill for development guidance.

```bash
# Switch to a custom update-checker protocol
skillkit config set-update-protocol my-custom-protocol
```

**Private repository support:** If the GitHub repository hosting the CLI releases is private, unauthenticated requests return HTTP 404. Set `releaseToken` to a GitHub personal access token (or `SKILLKIT_RELEASE_TOKEN` env var) to authenticate these requests.

**Failure backoff (Plan B):** To avoid blocking the terminal on network failures, the update check uses a failure-count backoff strategy:

- The check times out after **3 seconds**.
- Each consecutive failure increments a counter stored in `~/.skillkit-update-cache.json` (mode `600`).
- Once **3 consecutive failures** have accumulated, a warning is printed — but at most once every **24 hours** to avoid spamming output.
- On the first successful check, the failure counter is reset to `0`.

**Skipped subcommands:** The update check is skipped automatically for all `skillkit config` subcommands to keep those commands instant.

**Disable the update check:**

```bash
# Via config file
skillkit config set-update-check false

# Via env var (takes precedence)
export SKILLKIT_UPDATE_CHECK=false
```

**Update cache file:** `~/.skillkit-update-cache.json` — stores `{ failureCount, lastFailureWarnAt }` between runs.

---

## Project Batch-Install Config — `.skillkit.yaml`

Committed to source control. Describes the set of skills required by a project and which AI agent they should be installed for. Used by `skillkit sync`.

### Schema

```typescript
interface SkillkitYaml {
  agent?: 'copilot' | 'claude' | 'roo';  // top-level default; default: "copilot"
  skills: Array<string | SkillkitEntry>;
}

interface SkillkitEntry {
  ref: string;                            // "<author>/<name>[@version]" or "local:<name>"
  agent?: 'copilot' | 'claude' | 'roo';  // per-entry agent override
  // Note: "version" key is NOT supported for "local:" refs — validation error if used
}
```

### Supported Formats

Each entry in `skills` can be:
- A plain string: `"<author>/<name>[@version]"` — installs from the registry
- An object: `{ ref: "<author>/<name>[@version]", agent?: "..." }` — registry ref with per-skill agent override
- A local string: `"local:<name>"` — installs from `skills.local/<name>/` without network
- A local object: `{ ref: "local:<name>", agent?: "..." }` — local ref with per-skill agent override

### Local Skills (`local:` entries)

Skills in the project-local `skills.local/` directory can be added using the `local:` prefix. No network connection is required — the skill files are copied directly from the filesystem.

```yaml
skills:
  # Local skill — mapped to skills.local/my-tool/
  - local:my-tool

  # Local skill with per-skill agent override
  - ref: local:my-tool
    agent: claude
```

**Rules for `local:` entries:**
- The `<name>` part maps to the directory name under `skills.local/`: `local:my-tool` → `skills.local/my-tool/`
- `version` is **not supported** for `local:` entries — local skills always use their current directory contents. Adding a `version` key alongside a `local:` ref causes a validation error and non-zero exit.
- The `agent` key is allowed and works the same way as for registry entries.
- `skillkit sync` installs local skills without making any registry network requests.
- If `skills.local/<name>/` does not exist, the skill is marked as failed in the summary; other skills continue to install (partial-failure isolation, non-zero exit if any failures).

### Example File

```yaml
# Agent to install skills for: copilot (default), claude, or roo
agent: copilot

skills:
  # Pin to a specific version (registry)
  - anthropics/mcp-builder@1.0.0

  # Resolve to the latest published version (registry)
  - anthropics/skill-creator

  # Per-skill agent override (registry)
  - ref: zlink-cloudtech/readme-creator
    agent: claude

  # Project-local skill (no network required)
  - local:my-tool

  # Local skill with per-skill agent override
  - ref: local:my-tool
    agent: claude
```

### Adding Skills

```bash
# Add a registry skill dependency (creates .skillkit.yaml if it doesn't exist)
skillkit add anthropics/mcp-builder@1.0.0

# Add with a per-skill agent override
skillkit add anthropics/skill-creator --agent claude

# Update an existing entry (same author/name, different version or agent)
skillkit add anthropics/mcp-builder@2.0.0

# Add a project-local skill (validates that skills.local/my-tool/ exists)
skillkit add local:my-tool

# Add a local skill with per-skill agent override
skillkit add local:my-tool --agent claude

# Use a custom config file path
skillkit add anthropics/mcp-builder --config ./team-skills.yaml
```

`add` is **idempotent**: if the ref and agent are already present, it prints a notice and exits cleanly. If the same `author/name` (or `local:<name>`) exists with a different version or agent, the entry is **updated in place**.

### Generating a Template

```bash
# Creates .skillkit.yaml in the current directory
skillkit sync init

# Overwrite an existing file
skillkit sync init --force
```

### Running Sync

```bash
# Install all skills from .skillkit.yaml (default path)
skillkit sync

# Use a custom config file path
skillkit sync --config ./team-skills.yaml

# Force re-download all skills (even if already installed at same version)
skillkit sync --force
```

Sync is **idempotent**: skills already installed at the declared version are silently skipped unless `--force` is passed.

---

## Container Deployment

The `@zlink-cloudtech/skills-registry` backend ships with a multi-stage `backend/Dockerfile` (build context: **repo root**) that produces a lean production image based on `node:20-alpine`.

### Building the Image

```bash
# Run from repo root — the Dockerfile lives in backend/ but needs workspace context
docker build -f backend/Dockerfile -t skills-registry:latest .
```

To pin a specific Node.js version:

```bash
docker build -f backend/Dockerfile --build-arg NODE_VERSION=22 -t skills-registry:v0.1.0 .
```

### Running the Container

```bash
docker run -d \
  -e SKILLREG_TOKEN=<your-secret-token> \
  -p 3000:3000 \
  -v skills-data:/data/skills \
  --name skills-registry \
  skills-registry:latest
```

`SKILLREG_TOKEN` has no built-in default — the container will start but uploads will be unauthenticated unless this variable is supplied.

### Container Environment Variables

All [registry server environment variables](#registry-server-environment-variables) apply. In a container context the defaults change slightly:

| Variable | Container Default | Notes |
|----------|-----------------|-------|
| `SKILLREG_PORT` | `3000` | The image `EXPOSE`s port 3000; map with `-p <host>:3000` |
| `SKILLREG_STORAGE_DIR` | `/data/skills` | Declared as a Docker `VOLUME`; mount a named volume to persist data |
| `SKILLREG_TOKEN` | — | **Must be supplied at runtime** — never bake into the image |
| `SKILLREG_PUBLIC_READ` | `true` | Set to `false` to require auth on all endpoints |

### Volume

Skill tarballs and manifests are written to `/data/skills` inside the container. Declare a named volume to persist data across container restarts:

```bash
# Create the volume once
docker volume create skills-data

# Use it every time you run the container (-v skills-data:/data/skills)
```

### Image Characteristics

| Property | Value |
|----------|-------|
| Base image | `node:20-alpine` |
| Build stages | 2 (builder + production) |
| Process user | `node` (UID 1000, non-root) |
| Persisted volume | `/data/skills` |
| Exposed port | `3000` |

> **Security note**: `SKILLREG_TOKEN` must be injected via a runtime secret or environment variable — never via `docker build --build-arg`. See [ADR-009](adr/ADR-009-docker-container-image.md) for the full rationale.

---

## Agent Install Paths

The `--agent` flag (for `download`) and the top-level `agent` field (for `sync`) control where skill files are extracted:

| Agent | Install prefix | Example |
|-------|---------------|---------|
| `copilot` (default) | `.github/skills/<author>/<name>/` | `.github/skills/anthropics/mcp-builder/` |
| `claude` | `.claude/skills/<author>/<name>/` | `.claude/skills/anthropics/mcp-builder/` |
| `roo` | `.roo/skills/<author>/<name>/` | `.roo/skills/anthropics/mcp-builder/` |
| `costrict` | `.roo/skills/<author>/<name>/` | `.roo/skills/anthropics/mcp-builder/` |
| `dsh` | `.agents/skills/<name>/` | `.agents/skills/mcp-builder/` |

`--output <path>` always overrides the agent-derived path for the `download` command. Resolved in `cli/src/lib/agent-paths.ts#resolveInstallPath`.

`--global` installs under the home directory instead of the current project:
`~/.copilot/skills`, `~/.claude/skills`, `~/.roo/skills`, `~/.hermes/skills`, and
`$DSH_HOME/skills` for `dsh` (default `~/.dsh/skills`).

> **Agent Aliases:** `costrict` is an alias for `roo` — it shares the same install paths and
> all underlying behavior. Aliases are declared in `AGENT_ALIASES` in
> `cli/src/lib/agent-paths.ts` and are automatically reflected in `AGENT_PATHS`,
> `AGENT_GLOBAL_PATHS`, and all completion scripts.

### Interactive Mode: `--agent`, `--global`, and `--output` Pre-selection

When `skillkit download` is invoked with no positional skill reference, the CLI enters **interactive mode**:

- If `--agent <type>` is **not** passed, the interactive flow prompts the user to choose an agent type (Copilot, Claude, Roo, Hermes, or DSH) before displaying the skill list.
- If `--agent <type>` **is** passed, the agent type is pre-selected and the agent-selection step is skipped; the flow proceeds directly to the install-scope prompt.
- If `--global` is **not** passed (and `--output` is not set), the interactive flow prompts the user to choose **Project-local** or **Global** install scope after the agent selection step.
- If `--global` **is** passed, the install scope is pre-resolved and the scope-selection step is skipped.
- `--output <path>` overrides both `--agent` and `--global` as the install destination; both agent-selection and scope-selection prompts are still shown (unless `--agent` and/or `--global` are also specified), but the final install path is the explicit `--output` value.

**Examples:**

```bash
# Interactive mode — prompts for agent type, then install scope, then skill selection
skillkit download

# Pre-select agent, skip agent prompt; still prompts for install scope
skillkit download --agent claude

# Pre-select global scope, skip scope prompt; still prompts for agent
skillkit download --global

# Pre-select agent AND global scope — skips both prompts, goes directly to skill selection
skillkit download --agent copilot --global

# Custom output path — overrides agent-derived path; scope prompt still skipped
skillkit download --output ./my-custom-skills/

# Pre-select agent AND custom output (output wins for install destination)
skillkit download --agent roo --output ./override/
```

## Registry Upstreams

The registry can periodically pull skills from multiple upstreams. All clients use the same registry URL and existing skill endpoints. Configure a stable, unique upstream `id` to namespace its skills.

| Variable | Default | Description |
|----------|---------|-------------|
| `SKILLREG_UPSTREAMS_CONFIG` | unset | Path to the upstream YAML configuration. An unset value disables synchronization. |
| `SKILLREG_UPSTREAM_SYNC_INTERVAL_SECONDS` | `3600` | Seconds between pulls. `0` enables manual synchronization only. |
| `SKILLREG_UPSTREAM_TIMEOUT_MS` | `30000` | Timeout for an upstream sync run in milliseconds. |

Example `upstreams.yaml`:

```yaml
upstreams:
  - id: company-1
    type: github
    repo: example-org/skills
    ref: main
    path: skills
    # Any environment variable name works here (not tied to GITHUB_TOKEN):
    tokenEnv: MY_GITHUB_TOKEN
  - id: company-2
    type: npm
    registry: https://registry.npmjs.org
    packages: ["@example-org/my-skill"]
    # Alternatively put the token directly in this file (use token or tokenEnv, not both):
    token: npm_example_token
```

- The `id` matches `^[a-z0-9][a-z0-9-]{0,62}$`, is unique, and cannot be `local`. Keep the same id for the same source across configuration changes.
- `tokenEnv` names any environment variable that holds the upstream token; it is optional for public sources. Export that variable before starting the registry.
- `token` is an optional inline alternative to `tokenEnv`. Specify either one, not both. Prefer `tokenEnv`; if the YAML file contains a token, restrict its permissions and keep it out of version control.
- The GitHub adapter scans directories containing `SKILL.md` under `path` on `ref` (defaults: repository root and `main`). It uses the version in `SKILL.md` when present. Set `apiBaseUrl` and `webBaseUrl` for GitHub Enterprise.
- The npm adapter imports all published versions of the configured packages. Each archive must have a root `SKILL.md` after removing npm's `package/` prefix. npm package metadata supplies missing fields and its version takes precedence. The adapter verifies the npm integrity digest.
- Registry metadata is optional in external skills. The open Agent Skills format only requires `name` and `description`; adapters fill the rest: `version` becomes `unknown` when missing, `license` becomes `UNKNOWN`, `author` falls back to the repository owner (GitHub) or package author/scope (npm), `homepage` defaults to the upstream link, and `tags` default to `[]`. Explicit values in `SKILL.md` are preserved. npm versions always take precedence over `SKILL.md`.
- The archive must contain `SKILL.md` with valid `name` and `description`. Downloads and repacked skills are capped at 10 MB. A GitHub repository snapshot exceeding that limit fails the pull.

With a non-zero interval the registry pulls once at startup and then periodically; with `0` only manual pulls run. `POST /upstreams/company-1/sync` requests an immediate pull. `GET /upstreams` reports the last run and errors. Both use the registry Bearer token. Cache contents are persisted even when the upstream is unavailable or a version is removed there. Cached versions are immutable. Deleting a cached version permits the next pull to restore it if it is still available in the upstream.

For Helm, enable `upstreams.enabled`, put the same array under `upstreams.config`, set `upstreams.intervalSeconds` and `upstreams.timeoutMs` as needed, and reference a Kubernetes Secret through `upstreams.existingSecret`. Run one registry replica per persistent storage volume with synchronization enabled to avoid duplicate sync scheduling.

```bash
skillkit list company-1:
skillkit download company-1:example-org/my-skill@1.0.0
```

For agents that place all skill directories directly under one base directory, same-named skills occupy the same install path. Use `--output` to install them into different bases. Namespaced Hermes paths include the requested namespace. On Windows, `:` in a Hermes namespace is not a valid directory name, so use a non-namespaced agent or a different install layout.
