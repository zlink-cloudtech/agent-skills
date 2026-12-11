# System Map

**Purpose**: Centralized index of all authoritative documentation for the project. Enables AI agents to quickly locate relevant context without scanning the entire codebase.

**Template Version**: 2.0.0
**Version**: 1.6.0 | **Created**: 2026-03-21 | **Last Updated**: 2026-04-11
**Maintained By**: zlink-cloudtech
**Review Frequency**: After each major feature completion

---

## Project Identity

**Project**: Agent Skills Platform
**Description**: A pnpm monorepo providing a CLI tool (`@zlink-cloudtech/skillkit`) for
downloading, uploading, and managing AI agent skill packages, backed by a REST API
registry server (`@zlink-cloudtech/skills-registry`) that stores and serves versioned
skill tarballs.

### Core Principles

1. **Monorepo Package Architecture** — Two independently publishable packages (`cli/`, `backend/`) in a pnpm workspace; packages MUST be buildable and testable in isolation.
2. **CLI Interface & Developer Experience** — `skillkit <verb>` is the primary user surface; actionable errors; install-to-first-success ≤ 2 minutes.
3. **Integration-Test-First (NON-NEGOTIABLE)** — TDD with Vitest integration tests written before implementation; Red-Green-Refactor cycle strictly enforced.
4. **Secure by Default** — POST /skills requires Bearer auth; credentials stored at `600` permissions; env vars take precedence over config files.
5. **Semver & Immutability** — Skills identified by `<author>/<name>@<version>`; published versions MUST NOT be overwritten (409 on duplicate).

### Technology Stack

| Category | Technology | Purpose |
|----------|-----------|---------|
| Language | TypeScript 5.x | All source code (strict, ES2022, NodeNext) |
| Runtime | Node.js ≥ 20.0.0 | Server and CLI execution environment |
| Package manager | pnpm ≥ 9.0.0 | Workspace dependency management |
| HTTP server | Express ^4.19 | Skills registry REST API |
| File upload | multer ^1.4.5-lts | Multipart tarball upload handling |
| CLI framework | Commander.js ^12 | CLI command/flag parsing |
| Interactive prompts | @inquirer/prompts ^3 | Keyboard-driven interactive prompts (checkbox, select, confirm) — ESM-native |
| ASCII art rendering | figlet ^1.7 | ASCII logo rendering for interactive CLI header |
| Terminal color | chalk ^5 | Human-readable CLI output |
| Tar packaging | tar ^7 | Skill tarball creation and extraction |
| Test framework | Vitest ^1.6 | Integration test execution |

### Project Components

| Component | Location | Technology | Purpose |
|-----------|----------|------------|---------|
| Skills Registry API | `backend/` | Express + TypeScript | REST API for storing and serving skill packages |
| skillkit CLI | `cli/` | Commander.js + TypeScript | CLI for downloading, uploading, and managing skills; `download` supports interactive mode (no-arg) via `@inquirer/prompts` |
| Interactive Flow Module | `cli/src/lib/interactive-flow.ts` | TypeScript | Orchestrates the full interactive download pipeline: agent-select → install-type-select → skill-select → review → confirm → install → report; exposes `runInstallTypeSelect` for project-local/global scope prompt; merges `LocalSkillEntry[]` into catalog before skill-select prompt |
| Skill Catalog Builder | `cli/src/lib/catalog.ts` | TypeScript | Builds `SkillCatalogEntry[]` from registry + local metadata; merges `LocalSkillEntry[]` from `skills.local/`, deduplicates by directory-name preference (local-first), sorts local entries before registry entries; resolves installed badges |
| Local Skills Scanner | `cli/src/lib/local-scanner.ts` | TypeScript | Scans `skills.local/` directory: validates `skill.json` manifests, skips symlinks with stderr warning, handles permission errors gracefully; returns `LocalSkillEntry[]` |
| ASCII Header Renderer | `cli/src/lib/ascii-header.ts` | TypeScript | Renders figlet ASCII header with brand product name and CLI version |
| Interactive Session Model | `cli/src/lib/interactive-session.ts` | TypeScript | Defines `InteractiveDownloadSession` interface (incl. `global` field) and stateless state-transition helpers; steps: agent-select → install-type-select → skill-select → review → confirm → installing → completed/cancelled/failed |
| Integration Tests | `tests/` | Vitest | End-to-end user-story verification, including local-skills scan, local download/install, local list badges, local sync entries, and installed command local-source display |
| Skill Packages | `skills/` | Markdown + JSON | Local skill packages (mcp-builder, skill-creator, readme-creator) |

---

## Essential Artifacts

<!--
Status values: ✅ Active | ⚠️ Missing | 🗑️ Deprecated
Fill tables based on your project type. Not all categories apply to every project.

Common artifacts by project type:
- Web Backend: System Architecture, Database Schema, API Design, Deployment Config
- CLI Tool: Command Structure, Plugin Architecture, Distribution Config
- Frontend App: Component Hierarchy, State Management, Routing Map
- Library/SDK: Public API Reference, Compatibility Matrix, Usage Examples
- Microservices: Service Topology, Contract Catalog, Inter-service Auth
- Data Pipeline: Data Flow Diagram, Schema Registry, Processing SLAs

Add rows that are relevant; remove or leave empty categories that don't apply.
-->

### 🏛️ Architecture & Design

| Artifact | Location | Status | Last Updated | Description |
|----------|----------|--------|--------------|-------------|
| Project Overview & API Spec | `AGENTS.md` | ✅ Active | 2026-04-10 | Technical reference: storage layout, auth model, install paths, env vars, CLI commands, routes; `skillkit completion` now supports bash/zsh/fish/powershell |
| Architecture Document | `docs/architecture.md` | ✅ Active | 2026-03-22 | System context (C4 L1/L2), container responsibilities, data model, storage layout, security model |
| API Reference | `docs/api-reference.md` | ✅ Active | 2026-03-22 | All 5 REST endpoints with request/response shapes, auth model, error codes, type definitions |
| Configuration Reference | `docs/configuration.md` | ✅ Active | 2026-04-09 | Backend env vars, ~/.skillkitrc.json schema (incl. releaseToken, checkUpdates), automatic update check behavior, .skillkit.yaml format (incl. `local:<name>` entries and validation rules), agent install paths |
| Brand Configuration Guide | `docs/brand-configuration.md` | ✅ Active | 2026-03-27 | User-facing guide: brand profile fields, visible effects, apply/preview/check workflow, step-by-step white-labeling |

### 📐 Configuration & Infrastructure

| Artifact | Location | Status | Last Updated | Description |
|----------|----------|--------|--------------|-------------|
| Environment Variables Reference | `.env.example` | ✅ Active | 2026-03-21 | All backend and CLI env vars with descriptions |
| Workspace Config | `pnpm-workspace.yaml` | ✅ Active | 2026-03-21 | pnpm workspace package declarations |
| Root TypeScript Config | `tsconfig.base.json` | ✅ Active | 2026-03-21 | Shared TS settings (ES2022, NodeNext, strict) |
| Registry Server Dockerfile | `backend/Dockerfile` | ✅ Active | 2026-03-22 | Multi-stage Docker image (node:20-alpine); build context is repo root; REGISTRY_TOKEN injected at runtime |
| Docker Build Exclusions | `.dockerignore` | ✅ Active | 2026-03-22 | Excludes cli/, tests/, specs/, .env, node_modules from Docker build context |

### 🧪 Quality & Testing

| Artifact | Location | Status | Last Updated | Description |
|----------|----------|--------|--------------|-------------|
| Integration Tests | `tests/integration/` | ✅ Active | 2026-04-10 | Vitest tests for all CLI user stories (download, upload, list, show, init, config, sync, interactive download including install-type-select step, update-check Plan B backoff, PowerShell completion AC-PS1–AC-PS6) |
| Sync Integration Tests | `tests/integration/sync.test.ts` | ✅ Active | 2026-03-22 | US6: batch install, version pinning, partial failure, sync init (8 AC) |
| Test Fixtures | `tests/fixtures/mock-skill/` | ✅ Active | 2026-03-21 | Mock skill package (skill.json + SKILL.md) used in test suite |
| Vitest Config | `tests/vitest.config.ts` | ✅ Active | 2026-03-21 | Test runner configuration (include patterns, timeout, environment) |
| Sandbox Dockerfile | `sandbox/Dockerfile` | ✅ Active | 2026-04-11 | Builds sandbox image with kubectl (v1.31.0 default), helm (v3.17.0 default), and skillkit CLI pre-installed; accepts ARG-based custom download URLs (`KUBECTL_URL`/`HELM_URL`) and pre-supplied local binaries (`KUBECTL_SUPPLIED`/`HELM_SUPPLIED`) |
| Sandbox Host Script | `sandbox/sandbox.sh` | ✅ Active | 2026-04-11 | Orchestrates sandbox lifecycle: build, registry start (docker or kind/helm mode), skill seeding, kubeconfig export and bind-mount injection (kind mode), and container entry; supports `--kubectl-url`/`--helm-url` with http/https/file:// schemes |
| Sandbox Entrypoint | `sandbox/entrypoint.sh` | ✅ Active | 2026-04-11 | Container startup script: bash completion, PowerShell profile, welcome banner with kubectl/helm versions, kind-mode cluster hints, interactive shell |

### 🧭 Project Memory

<!--
  These entries anchor the Gap Analysis in /speckit.plan.
  Always keep status up to date so agents do not incorrectly create bootstrap tasks
  for files that already exist on disk.
-->

| Artifact | Location | Status | Last Updated | Description |
|----------|----------|--------|--------------|-------------|
| System Map | `.specify/memory/system-map.md` | ✅ Active | 2026-03-21 | Living index of all project components and documentation |
| Project Constitution | `.specify/memory/constitution.md` | ✅ Active | 2026-03-21 | Governing principles and architectural constraints |

### 📚 Decisions & Standards

| Artifact | Location | Status | Last Updated | Description |
|----------|----------|--------|--------------|-------------|
| Architecture Decision Records | `docs/adr/` | ✅ Active | 2026-04-11 | ADR-001 through ADR-014: filesystem storage, SHA256 integrity, semver sort, single token, type-only imports, YAML format, multer upload, node:crypto, Docker container image, brand config, @inquirer/prompts interactive select, figlet ASCII header, local skill dir-name key, bind-mount kubeconfig injection |
| ADR-011: @inquirer/prompts | `docs/adr/ADR-011-inquirer-prompts-interactive-select.md` | ✅ Active | 2026-03-28 | Decision to use @inquirer/prompts for interactive multi-select; review-step workaround; alternatives rejected |
| ADR-012: figlet ASCII Header | `docs/adr/ADR-012-figlet-ascii-header.md` | ✅ Active | 2026-03-28 | Decision to use figlet for ASCII logo rendering; brand configurability integration; alternatives rejected |
| Quickstart Guide | `docs/quickstart.md` | ✅ Active | 2026-03-29 | Getting started for consumers, skill authors, and teams using batch sync; interactive flow includes install-scope selection step |

---

## Integration Points

### External Services

<!-- List third-party services, APIs, or platforms the project depends on. Leave empty if none. -->

| Service | Type | Documentation | Purpose |
|---------|------|---------------|---------|

### Internal Dependencies

<!-- List internal modules or services that this project depends on or exposes. Leave empty if not applicable. -->

| Module | Location | Interface | Description |
|--------|----------|-----------|-------------|

---

## Knowledge Sources

### Documentation

<!-- List user-facing and developer-facing documentation. -->

| Topic | Location | Type | Description |
|-------|----------|------|-------------|
| Agent/Developer Reference | `AGENTS.md` | Developer Guide | Authoritative reference for build commands, env vars, storage layout, conventions |
| Copilot Instructions | `.github/copilot-instructions.md` | Developer Guide | Build/test/lint commands and architecture summary for AI agents |

### Technical Context

<!-- List domain-specific resources, guides, or references relevant to this project. -->

| Domain | Resource | Description |
|--------|----------|-------------|
| Skill Authoring | `dev-skills` repository (`AGENTS.md`) | Canonical skill manifest format, authoring gates, version-bump and publishing rules |
| Published Skills | `dev-skills` repository (`skills/<organization>/<name>/`) | Skills published to the registry (moved out of this repository) |
| CLI User Guide | `skills/skillkit-guide/SKILL.md` | skillkit CLI commands, configuration and sync format in skill form; updated with the CLI in the same commit |

---

## Using the System Map

### For Planning (`/speckit.plan`)

1. **Identify Touched Components**: Cross-reference feature requirements with the Architecture & Design section.
2. **Flag Gaps**: If a touched component has status "⚠️ Missing", add a Bootstrapping Task to Phase N.
3. **Extract Context**: Include relevant artifacts in the "Relevant System Context" section of `plan.md`.

### For Task Generation (`/speckit.tasks`)

1. **Bind Context to Tasks**: For tasks touching specific modules, append `(Ref: <location>)` to task descriptions.
2. **Verify Prerequisites**: Check the Configuration & Infrastructure section for setup requirements.

### For Implementation (`/speckit.implement`)

1. **Follow Standards**: Reference the Code Style Guide and Development Guidelines.
2. **Check Decisions**: Review related ADRs before making architectural changes.

---

## Maintenance Protocol

### When a Feature is Completed

1. **Update Status**: Change artifact status from "⚠️ Missing" to "✅ Active".
2. **Record Location**: Fill in the actual file path or URL.
3. **Update Timestamp**: Set "Last Updated" to the current date.
4. **Add Description**: Briefly describe what the artifact contains.

### When an Artifact is Deprecated

1. **Change Status**: Mark as "🗑️ Deprecated".
2. **Add Reason**: Note why it was deprecated and what replaced it.
3. **Archive**: Move to an `archive/` directory if still needed for reference.

---

## Bootstrap Checklist

Review the Essential Artifacts tables above. Any artifact with status "⚠️ Missing" that is critical to your project should be prioritized for creation. The `/speckit.converge` phase will use this map to identify and close documentation gaps.

---

**Instructions for Agents**:

- **DO** treat this map as the authoritative index of documentation.
- **DO** propose updates to this map when creating or discovering new artifacts.
- **DO** flag missing artifacts during planning phases.
- **DO NOT** assume artifacts exist if not listed here or marked as "⚠️ Missing".
- **DO NOT** create duplicate documentation without updating this index.
- **DO NOT** add new sections or restructure this document. Only fill tables and update status fields.
- **DO NOT** add entries from `specs/` to this map. The `specs/` directory contains transient development artifacts (feature specs, plans, tasks). Their knowledge should be distilled into permanent documentation during the Converge phase — only those resulting permanent documents belong in this map.
