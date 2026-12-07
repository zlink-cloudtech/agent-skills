# Agent Skills Platform

[![Docker Build](https://github.com/zlink-cloudtech/agent-skills/actions/workflows/docker-build.yml/badge.svg)](https://github.com/zlink-cloudtech/agent-skills/actions/workflows/docker-build.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.4+-blue)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20+-green)](https://nodejs.org)
[![License](https://img.shields.io/badge/License-MIT-yellow)](#license)

**A modular ecosystem for creating, sharing, and managing reusable skills for AI agents.**

The Agent Skills Platform enables seamless skill distribution and discovery through a registry system. Developers can package skills (tools, workflows, integrations) once and use them across multiple AI agent platforms.

---

## Features

- 🎯 **Unified Skill Registry** - Centralized storage and discovery for agent skills
- 📦 **CLI Tool** - Easy publish, download, and management of skills via command line
- 🔐 **Secure Distribution** - Token-based authentication for publishing and optional public/private access
- 🏗️ **TypeScript-First** - Fully typed monorepo with strict mode enabled
- 🧪 **Integration Tests** - Comprehensive test coverage with Vitest
- 🚀 **Ready to Publish** - GitHub Package Registry support for npm distribution
- 🐳 **Docker & Kubernetes** - Multi-stage Dockerfile and Helm chart for production deployment

---

## Quick Start

**Prerequisites:**
- Node.js ≥20.0.0
- npm or yarn
- A GitHub Personal Access Token (classic) with `read:packages` scope

### Configure GitHub Token

The CLI is distributed via **GitHub Package Registry**, which requires authentication.

1. Go to [github.com/settings/tokens](https://github.com/settings/tokens) → **Generate new token (classic)**
2. Enable the **`read:packages`** scope (required to download packages)
3. Copy the generated token (starts with `ghp_`)

Then configure npm/pnpm to use it:

```bash
# Scope GitHub Package Registry to @zlink-cloudtech packages only
npm config set @zlink-cloudtech:registry https://npm.pkg.github.com

# Set your auth token for GitHub Package Registry
npm config set //npm.pkg.github.com/:_authToken <your-ghp-token>
```

> [!IMPORTANT]
> Do **not** use `--registry=https://npm.pkg.github.com` on the install command — that would route
> all dependency requests (e.g. `commander`, `chalk`) through GitHub's registry, causing 404 errors.
> The scoped config above ensures only `@zlink-cloudtech` packages use GitHub Package Registry.

### Installation

```bash
npm install -g @zlink-cloudtech/skillkit@latest
```

With **pnpm**, the equivalent `~/.npmrc` entries are:

```ini
@zlink-cloudtech:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=<your-ghp-token>
```

Then install:

```bash
pnpm install -g @zlink-cloudtech/skillkit@latest
```

### Basic Usage

**List available skills:**
```bash
npx skillkit list
```

**Search for skills:**
```bash
npx skillkit list --search keyword
```

**Download a skill:**
```bash
npx skillkit download <author>/<skill-name>
```

**Configure authentication token:**
```bash
npx skillkit config set-token <your-token>
```

> [!TIP]
> Token is saved to `~/.skillkitrc.json` (mode 600, secure). You can also set `SKILLKIT_TOKEN` environment variable to override.

### For Registry Administrators

Deploy the registry server:

<details>
<summary><h3>Docker</h3></summary>

> [!NOTE]
> 镜像托管在 GitHub Container Registry（GHCR），可见性为 **internal**，仅限组织成员访问。拉取前需先使用具备 `read:packages` 权限的 GitHub Token 登录：
>
> ```bash
> echo "<your-ghp-token>" | docker login ghcr.io -u <your-github-username> --password-stdin
> ```
>
> Token 在 [github.com/settings/tokens](https://github.com/settings/tokens) 生成（classic token，勾选 `read:packages`）。

```bash
docker run -p 3000:3000 \
  -e REGISTRY_TOKEN=<your-token> \
  -v skills-data:/data/skills \
  ghcr.io/zlink-cloudtech/skills-registry:latest
```

</details>

<details>
<summary><h3>Kubernetes (Helm)</h3></summary>

```bash
helm install my-registry ./charts/skills-registry \
  --set auth.token=<your-token>
```

See [charts/skills-registry/README.md](./charts/skills-registry/README.md) for full configuration.

</details>

---

## How It Works

### `@zlink-cloudtech/skillkit` — CLI Tool

The primary tool for users to interact with the skill registry.

**Key Commands:**
```bash
skillkit list [--search pattern]           # Discover available skills
skillkit download                          # Interactive skill browser (ASCII header + multi-select)
skillkit download <author>/<skill>         # Download a skill directly (non-interactive)
skillkit pack <path-to-skill>              # Build a .skill package
skillkit publish <path-to-skill-or-package> # Share a skill directory or package (requires auth)
skillkit config set-token <token>          # Save authentication token
skillkit completion [bash|zsh|fish]        # Output shell completion script
```

**Interactive Download Workflow:**

Run `skillkit download` (no arguments) to launch the interactive skill browser:

1. Catalog fetched from registry → ASCII header rendered with logo, name, and version
2. Choose your target agent type (Copilot, Claude, Roo, or Hermes)
3. Browse a scrollable, multi-select skill list — `Space` to toggle, `Enter` to confirm
4. Review step shows the description for each selected skill
5. Final confirmation prompt — confirm to install, `n` or `Ctrl+C` to cancel cleanly

Skills already installed are marked with an `[installed]` badge. Use `--agent <type>` to pre-select the agent and skip the agent-type prompt.

**Installation Paths (configurable with `--agent` or `--output`):**
| Agent | Default Path |
|-------|------|
| GitHub Copilot (default) | `.github/skills/<name>/` |
| Claude | `.claude/skills/<name>/` |
| Roo | `.roo/skills/<name>/` |
| Costrict _(alias for Roo)_ | `.roo/skills/<name>/` |
| Hermes | `.hermes/skills/<author>/<name>/` |
| Custom | Use `--output <path>` to override |

Hermes differs from the other agents in two ways: it installs skills under a namespaced
`<author>/<name>` directory to avoid collisions between same-named skills from different
publishers, and `--global --agent hermes` installs to `~/.hermes/skills/<author>/<name>/`.

### `@zlink-cloudtech/skills-registry` — Backend

REST API server for storing and serving skills (deployed by administrators).

**Key Endpoints:**
- `GET /skills` — Discover skills
- `POST /skills` — Upload a skill package
- `GET /skills/:author/:name/:version/download` — Download skill package

**Environment Configuration:**
| Variable | Purpose | Default |
|----------|---------|---------|
| `REGISTRY_TOKEN` | Enable publishing | Required |
| `REGISTRY_PUBLIC_READ` | Allow public read | `true` |
| `STORAGE_DIR` | Skill storage path | `./storage/skills` |
| `PORT` | Server port | `3000` |

### Integration Tests

Comprehensive Vitest suite covering all user workflows. Run with `npm test` (see [docs/dev.md](./docs/dev.md)).

---

## Skill Frontmatter Format

Each skill is described by `SKILL.md` frontmatter and can be packaged into a `.skill` archive:

```yaml
---
name: skill-name
description: Brief description of what this skill does
license: MIT
metadata:
  organization: your-org
  author: your-name
  version: "1.0.0"
  homepage: https://github.com/your-org/your-skill
  tags:
    - agent
    - integration
  files:
    - references/
    - scripts/
  draft: false
---
```

Only `name`, `description`, and `license` are top-level fields. Everything else is grouped under
`metadata`. Legacy flat manifests are still read for compatibility, but new skills must use the
nested form.

Top-level fields:

| Field | Required | Description |
|-------|----------|-------------|
| `name` | ✅ | Plain skill slug — must match `^[a-z0-9_-]+$` |
| `description` | ✅ | Short description of what the skill does |
| `license` | ✅ | SPDX license identifier (e.g. `MIT`) |
| `metadata` | ✅ | Mapping that holds every other field |

`metadata` fields:

| Field | Required | Description |
|-------|----------|-------------|
| `organization` | — | Optional owning namespace used for qualified refs and package naming |
| `author` | ✅ | Author namespace |
| `version` | ✅ | Semantic version (e.g. `1.0.0`) |
| `homepage` | ✅ | Absolute `http(s)` URL for the skill or its project |
| `tags` | — | Array of keyword strings |
| `files` | — | Explicit file inclusion list for packaging |
| `draft` | — | When `true`, skill is a draft. `skillkit init` sets this by default. Must be `false` (or absent) before publishing. |

> [!NOTE]
> `skillkit publish` reads the `draft` flag from `SKILL.md` frontmatter. When `draft: true`, the CLI prompts you to promote the skill to a formal release before packaging and publishing.

---

## Configuration

The CLI respects this priority for settings:

```
Environment Variables > ~/.skillkitrc.json > Defaults
```

**Example ~/.skillkitrc.json:**
```json
{
  "token": "ghp_...",
  "registry": "https://registry.skills.zlink.dev"
}
```

> [!IMPORTANT]
> Config files are created with mode `600` (owner read/write only) for security.

---

## Scripts Tools

**Automation and utility scripts for streamlined development workflows.**

### Push Skills

Automated discovery and publishing of skills to the registry.

```bash
# Preview what will be pushed
npm run push-skills:dry-run

# Push all skills
npm run push-skills

# Push with parallelization
npm run push-skills -- --parallel=4
```

> See [docs/scripts/push-skills.md](./docs/scripts/push-skills.md) for complete documentation.

---

## Contributing & Development

We welcome contributions! For development setup, test commands, project structure, and technical conventions:

📖 **See [docs/dev.md](./docs/dev.md)** for complete development guide.

**Quick checklist:**
- Code is type-checked: `pnpm lint`
- All tests pass: `pnpm test`
- Changes are focused and documented

---

## License

MIT License. See individual package directories for license details.

---

## Resources

### For Users
- 📖 **[Configuration Guide](./docs/configuration.md)** — Token setup, registry URLs, environment variables
- 📚 **[API Reference](./docs/api-reference.md)** — Complete API endpoint documentation

### For Developers
- 🧑‍💻 **[Development Guide](./docs/dev.md)** — Setup, build commands, project structure, tech stack
- 🚀 **[CI/CD Workflows](./docs/ci-cd.md)** — GitHub Actions, automated testing, and npm publishing
- 🏗️ **[Architecture](./docs/architecture.md)** — System design, C4 diagrams
- 🎯 **[Technical Reference](./AGENTS.md)** — Conventions, skill manifest format, API details
- 🛠️ **[Scripts Documentation](./docs/scripts/)** — Automation utilities
  - [Push Skills](./docs/scripts/push-skills.md) — Auto-discover and publish skills

### Specifications
- 📋 **[Feature Specs](./specs/001-skills-platform/spec.md)** — Feature requirements
- 📋 **[Implementation Plan](./specs/001-skills-platform/plan.md)** — Development roadmap
