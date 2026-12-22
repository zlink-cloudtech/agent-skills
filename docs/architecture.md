# Architecture — Agent Skills Platform

**Status**: Living document | **Last Updated**: 2026-03-22

---

## Overview

The Agent Skills Platform is a pnpm monorepo with two independently publishable Node.js/TypeScript packages and a shared integration test suite.

| Package | npm Name | Role |
|---------|----------|------|
| `backend/` | `@zlink-cloudtech/skills-registry` | REST API registry server |
| `cli/` | `@zlink-cloudtech/skillkit` | CLI for consuming and publishing skills |
| `tests/` | `@zlink-cloudtech/skillkit-tests` | Vitest integration tests (not published) |

---

## System Context (C4 Level 1)

```
┌────────────────────────────────────────────────────────────┐
│                   Agent Skills Platform                    │
│                                                            │
│  ┌─────────────┐    CLI commands    ┌──────────────────┐   │
│  │  Developer  │ ─────────────────► │  skillkit CLI    │   │
│  └─────────────┘                    └────────┬─────────┘   │
│                                             │              │
│  ┌─────────────┐    skillkit upload         │ HTTPS REST   │
│  │ Skill Author│ ─────────────────►         ▼              │
│  └─────────────┘               ┌────────────────────────┐  │
│                                │   Skills Registry API  │  │
│                                └────────────────────────┘  │
└────────────────────────────────────────────────────────────┘
      │                                       │
      ▼                                       ▼
 npm install -g                     backend/storage/skills/
 @zlink-cloudtech/skillkit           (local filesystem)
      │
      ▼
 .github/skills/   .claude/skills/   .roo/skills/
 (installed skill files in agent config directories)
```

**External actors:**

| Actor | Interaction |
|-------|------------|
| Developer | Runs `skillkit download`, `list`, `show`, `sync` to install skills |
| Skill Author | Runs `skillkit upload`, `init` to publish skills |
| npm registry (npmjs.com) | Source for global `npm install -g @zlink-cloudtech/skillkit` |
| Agent Config Directories | Destination for extracted skill files per agent type |

---

## Container Architecture (C4 Level 2)

### skillkit CLI Containers

| Container | Source File | Responsibility |
|-----------|-------------|----------------|
| `skillkit binary` | `cli/src/index.ts` | Command parsing (Commander.js), orchestration of all subcommands |
| `RegistryClient` | `cli/src/lib/registry-client.ts` | HTTP wrapper over Registry REST API; throws descriptive errors on non-2xx |
| `Packager` | `cli/src/lib/packager.ts` | Tarball creation (`packSkill`), extraction (`extractSkill`), SHA256 verification (`sha256File`) |
| `Config Reader/Writer` | `cli/src/lib/config-file.ts` | Reads and writes `~/.skillkitrc.json` at mode `600` |
| `Agent Paths Resolver` | `cli/src/lib/agent-paths.ts` | Maps `--agent` flag value to filesystem install prefix |

### Skills Registry Containers

| Container | Source File | Responsibility |
|-----------|-------------|----------------|
| `Express HTTP Server` | `backend/src/app.ts` | Route wiring, middleware stacking (auth, multer, error handling) |
| `StorageService` | `backend/src/services/storage.ts` | Filesystem abstraction for skill manifests and tarballs |
| `Auth Middleware` | `backend/src/middleware/auth.ts` | `Authorization: Bearer` validation via `crypto.timingSafeEqual` |

### Data Stores

| Store | Location | Description |
|-------|----------|-------------|
| Skill Storage | `backend/storage/skills/` | Filesystem tree holding `skill.json` + `skill.tgz` per version |
| CLI Config | `~/.skillkitrc.json` | Bearer token and custom registry URL (mode `600`) |
| Agent Directories | `.github/skills/`, `.claude/skills/`, `.roo/skills/` | Per-agent install destinations |

---

## Storage Layout

```
backend/storage/skills/
└── <author>/          e.g. anthropics/
    └── <name>/            └── mcp-builder/
        └── <version>/             └── 1.0.0/
            ├── skill.json                     # SkillManifest + sha256 + publishedAt
            └── skill.tgz                      # Tarball of all skill files
```

**Key properties:**
- Version directories are **immutable** once written — duplicate version upload returns `409 Conflict`.
- `sha256` is computed server-side at upload time and stored alongside the manifest.
- `latestVersion` for `GET /skills` is the highest semver value across all version directories, not the newest upload.

---

## Data Model

### Core Types

```
SKILL.md on disk (canonical nested layout)
├── name:        string   top level, "<skill-name>", regex: ^[a-z0-9_-]+$
├── description: string   top level
├── license:     string   top level
└── metadata:
    ├── organization?: string  optional owner/namespace for published refs
    ├── author:      string
    ├── version:     string   semver e.g. "1.0.0"
    ├── homepage:    string   absolute http(s) URL; required on publish
    ├── tags:        string[]
    ├── files?:      string[] (optional explicit inclusion list for packaging)
    └── draft?:      boolean  CLI prompts before publishing

SkillManifest (runtime normalized shape — API responses, CLI)
├── name, description, license, organization, author, version, homepage, tags, files, draft

Legacy flat manifests (metadata fields at the top level) remain readable; writers always emit
the nested layout. Registry-managed `sha256`/`publishedAt` are written under `metadata` and read
from either location.

SkillVersion (GET /skills/:author/:name response items)
├── + publishedAt: string  ISO 8601 UTC
└── + sha256:      string  hex SHA256 of skill.tgz

SkillSummary (GET /skills response items)
└── latestVersion: string  (highest semver from all versions)

SkillRef (CLI parse)
├── author:  string
├── name:    string
└── version: string | undefined  (undefined → resolve to latest)
```

Published refs are derived as `<organization>/<name>` when `organization` is present; otherwise the system falls back to `<author>/<name>`.

### Entity Relationships

```
SKILL_AUTHOR  1──*  SKILL  1──+  SKILL_VERSION  1──+  SKILL_FILE
                                                      (skill.json, skill.tgz)

SKILLKIT_YAML  1──*  SKILLKIT_ENTRY
  (agent: copilot)     (ref: author/name[@version], agent?: override)

CLI_CONFIG  (singleton per user, ~/.skillkitrc.json)
  (token, registry)
```

---

## Key Architectural Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Storage backend | Local filesystem | Eliminates database dependency; paths directly inspectable; `StorageService` abstracts the boundary for future migration |
| Integrity checking | Server-side SHA256 at upload time | Authoritative hash stored once; clients verify after download without needing to agree on canonical serialisation |
| "Latest" version | Highest semver (descending `semver.sort`) | Upload order is unreliable; semver provides a deterministic total ordering |
| Authentication | Single `REGISTRY_TOKEN` Bearer | Sufficient for single-team registry; minimal operational overhead |
| Type sharing | CLI `type`-only imports from `backend/src/types/` | Zero runtime coupling; erased at compile time; keeps types DRY in the monorepo |
| Batch install config | `.skillkit.yaml` (YAML) | Human-readable, supports inline comments, maps directly to CLI download options |
| File upload | multer with `limits.fileSize: 10 MB` | 10 MB limit enforced before any file write; rejects oversized uploads as `413` |
| Hashing | `node:crypto` SHA256 | No extra dependencies; stable built-in available in Node.js ≥ 20 |

Full rationale for each decision: see [docs/adr/](./adr/).

---

## Security Model

- `POST /skills` requires `Authorization: Bearer <REGISTRY_TOKEN>` — always enforced.
- `GET` endpoints are public by default (`REGISTRY_PUBLIC_READ=true`). Set `REGISTRY_PUBLIC_READ=false` to require auth on all endpoints.
- Token comparison uses `crypto.timingSafeEqual` to prevent timing-side-channel attacks.
- `~/.skillkitrc.json` is written at mode `0o600` to protect stored credentials.
- Environment variables always override config file values — `SKILLKIT_TOKEN`, `SKILLKIT_REGISTRY`.

---

## Component Boundaries

**Rule**: `cli/` has no runtime imports from `backend/`. The CLI communicates with the registry exclusively via HTTP. `SkillManifest`, `SkillVersion`, and `SkillSummary` types are imported as `type`-only (erased at compile time), with `backend/` declared as a `devDependency` of `cli/`.

This boundary ensures the CLI and registry can be deployed, versioned, and published independently.

## Upstream Synchronization

The downstream API continues to expose the same skill summaries, version metadata and tarball download endpoints. The upstream sync service is the sole consumer of the adapter protocol.

```mermaid
flowchart LR
  GH[GitHub repositories] --> GA[GitHub adapter]
  NR[npm registries] --> NA[npm adapter]
  GA --> S[Upstream sync service]
  NA --> S
  S --> V[Manifest validation and packaging]
  V --> FS[(Filesystem cache)]
  P[Local uploads] --> FS
  FS --> API[Registry REST API]
  API --> CLI[skillkit]
```

Adapters register a factory by type and implement `listSkills(ctx)` and `fetchVersion(ctx, skill, version)`. The latter returns a skill directory and optional manifest defaults and overrides. The sync service validates the manifest, produces a standard skill tarball and records its SHA-256 digest and upstream source. It assigns the qualified namespace using the configured id.

Direct publications use `<storageDir>/<namespace>/<name>/<version>`. Upstream packages use `<storageDir>/.upstreams/<id>/<namespace>/<name>/<version>`. All versions are served by `StorageService` through the existing REST paths. Caches are isolated by id and retain working packages during an upstream outage.
