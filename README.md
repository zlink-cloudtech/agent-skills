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
- 📦 **CLI Tool** - Easy upload, download, and management of skills via command line
- 🔐 **Secure Distribution** - Token-based authentication for uploads and optional public/private access
- 🏗️ **TypeScript-First** - Fully typed monorepo with strict mode enabled
- 🧪 **Integration Tests** - Comprehensive test coverage with Vitest
- 🚀 **Ready to Publish** - GitHub Package Registry support for npm distribution
- 🐳 **Docker & Kubernetes** - Multi-stage Dockerfile and Helm chart for production deployment

---

## Quick Start

<details open>
<summary><h3>Local Development</h3></summary>

**Prerequisites:**
- Node.js ≥20.0.0
- pnpm ≥9.0.0

**Install & Build:**
```bash
# Clone and install dependencies
git clone https://github.com/zlinkcloudtech/agent-skills.git
cd agent-skills
pnpm install

# Build all packages
pnpm build

# Run tests
pnpm test
```

**Start Registry Server:**
```bash
cd backend
pnpm dev
# Server runs on http://localhost:3000
```

**Use CLI Tool:**
```bash
cd cli
npx tsx src/index.ts --help
```

</details>

<details>
<summary><h3>Docker & Kubernetes (Helm)</h3></summary>

**Run with Docker:**
```bash
docker run -p 3000:3000 \
  -e REGISTRY_TOKEN=<your-token> \
  -v skills-data:/data/skills \
  ghcr.io/zlink-cloudtech/skills-registry:latest
```

**Deploy with Helm:**
```bash
helm install my-registry ./charts/skills-registry \
  --set auth.token=<your-token>
```

See [charts/skills-registry/README.md](./charts/skills-registry/README.md) for full Helm configuration reference.

</details>

---

## Packages

### `@zlinkcloudtech/skills-registry` — Backend

Express-based REST API for storing and serving skill packages.

**API Endpoints:**
- `GET /skills` — List all skills (supports `?search=` filter)
- `POST /skills` — Upload a skill package (requires `Authorization: Bearer <token>`)
- `GET /skills/:author/:name` — List versions for a skill
- `GET /skills/:author/:name/:version` — Get version metadata
- `GET /skills/:author/:name/:version/download` — Download skill tarball

**Storage:** Skills stored as `backend/storage/skills/<author>/<name>/<version>/` with manifest (`skill.json`) and tarball (`skill.tgz`).

**Environment Variables:**
```
REGISTRY_TOKEN          # Required for upload authentication
REGISTRY_PUBLIC_READ    # Default: true (set false to require auth on all endpoints)
STORAGE_DIR             # Default: ./storage/skills
PORT                    # Default: 3000
```

### `@zlinkcloudtech/skillkit` — CLI

Command-line tool for interacting with the registry.

**Commands:**
```bash
skillkit list [--search pattern]      # List available skills
skillkit download <skill>              # Download and extract a skill
skillkit upload <path> [--public]      # Upload a skill package
skillkit config set-token <token>      # Save token to ~/.skillkitrc.json
```

**Installation Paths:**
| Agent | Path |
|-------|------|
| `copilot` (default) | `.github/skills/<author>/<name>/` |
| `claude` | `.claude/skills/<author>/<name>/` |
| `roo` | `.roo/skills/<author>/<name>/` |
| Custom `--output` | Override all above |

### `@zlinkcloudtech/skillkit-tests` — Integration Tests

Comprehensive Vitest suite covering all user stories and API endpoints.

---

## Skill Manifest Format

Each skill includes a `skill.json` manifest:

```json
{
  "name": "<author>/<skill-name>",
  "version": "1.0.0",
  "description": "Brief description of what this skill does",
  "author": "<your-name>",
  "tags": ["agent", "integration"],
  "license": "MIT",
  "files": ["src/", "README.md"]
}
```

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

## Development

```bash
# Type checking
pnpm lint

# Build all packages
pnpm build

# Run integration tests
pnpm test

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
├── backend/                    # REST API registry server
│   ├── src/
│   │   ├── app.ts             # Express factory
│   │   ├── routes/            # API endpoints
│   │   └── services/          # Business logic
│   └── storage/skills/        # Packaged skill storage
│
├── cli/                        # Command-line tool
│   ├── bin/skillkit.js         # Entry point
│   ├── src/commands/           # Subcommands
│   └── src/lib/                # Utilities (no CLI framework deps)
│
├── tests/                      # Integration tests
│   ├── helpers/                # Test utilities
│   └── fixtures/               # Test fixtures
│
├── charts/skills-registry/     # Helm chart for Kubernetes deployment
└── pnpm-workspace.yaml         # Monorepo config
```

---

## Technical Stack

| Component | Technology | Version |
|-----------|-----------|---------|
| Language | TypeScript | 5.4+ |
| Runtime | Node.js | 20+ |
| Package Manager | pnpm | 9.0+ |
| HTTP Server | Express | ^4.19 |
| CLI Framework | Commander.js | ^12 |
| File Packaging | tar | ^7 |
| Testing | Vitest | ^1.6 |

---

## Contributing

> [!TIP]
> For detailed development guidelines, see [AGENTS.md](./AGENTS.md) for technical reference and [specs/001-skills-platform/spec.md](./specs/001-skills-platform/spec.md) for feature specifications.

We welcome contributions! Please ensure:
- All tests pass: `pnpm test`
- Code is type-checked: `pnpm lint`
- Changes are focused and well-documented

---

## License

MIT License. See individual package directories for license details.

---

## Resources

- 📖 **Technical Reference** — [AGENTS.md](./AGENTS.md) — API specs, file formats, architecture
- 🏗️ **Architecture** — [docs/architecture.md](./docs/architecture.md) — System design and C4 diagrams
- 📚 **API Reference** — [docs/api-reference.md](./docs/api-reference.md) — Complete API endpoint documentation
- ⚙️ **Configuration** — [docs/configuration.md](./docs/configuration.md) — Environment variables and setup
- 🛠️ **Scripts Tools** — [docs/scripts/](./docs/scripts/) — Automation and utility scripts
  - [Push Skills](./docs/scripts/push-skills.md) — Auto-discover and publish skills to registry
- 🎯 **Feature Specs** — [specs/001-skills-platform/spec.md](./specs/001-skills-platform/spec.md) — Feature specifications
- 📋 **Implementation Plan** — [specs/001-skills-platform/plan.md](./specs/001-skills-platform/plan.md) — Development roadmap
