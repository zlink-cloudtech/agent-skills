# Architecture Decision Records

This directory contains Architecture Decision Records (ADRs) for the Agent Skills Platform, following the [Michael Nygard format](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions).

## Index

| ADR | Title | Status |
|-----|-------|--------|
| [ADR-001](./ADR-001-filesystem-storage.md) | Filesystem Storage for Skill Artifacts | Accepted |
| [ADR-002](./ADR-002-sha256-checksum-at-upload.md) | SHA256 Checksum Stored at Upload Time | Accepted |
| [ADR-003](./ADR-003-semver-descending-sort.md) | Semver Descending Sort for Latest Version | Accepted |
| [ADR-004](./ADR-004-single-bearer-token.md) | Single Bearer Token for Authentication | Accepted |
| [ADR-005](./ADR-005-cli-type-only-imports.md) | CLI Imports Backend Types Directly (type-only) | Accepted |
| [ADR-006](./ADR-006-skillkit-yaml-format.md) | `.skillkit.yaml` Format for Batch Install | Accepted |
| [ADR-007](./ADR-007-multer-upload-10mb-limit.md) | Multer for File Upload with 10 MB Limit | Accepted |
| [ADR-008](./ADR-008-node-crypto-sha256.md) | `node:crypto` and `node:fs` for Core I/O | Accepted |
| [ADR-009](./ADR-009-docker-container-image.md) | Docker Container Image for the Skills Registry Server | Accepted |
| [ADR-010](./ADR-010-brand-configurability-tooling.md) | YAML Profile + Inventory-Driven Brand Configurability Tooling | Accepted |
| [ADR-011](./ADR-011-inquirer-prompts-interactive-select.md) | `@inquirer/prompts` for Interactive Multi-Select | Accepted |
| [ADR-012](./ADR-012-figlet-ascii-header.md) | figlet for ASCII Logo Rendering | Accepted |
| [ADR-013](./ADR-013-local-skill-dir-name-as-key.md) | Local Skill Directory Name as Identity Key | Accepted |
| [ADR-014](./ADR-014-bind-mount-kubeconfig-injection.md) | Bind-Mount Kubeconfig Injection for kind Mode | Accepted |

| [ADR-015](./ADR-015-upstream-adapters-pull-cache.md) | Read-Only Upstream Adapters and Pull Cache | Accepted |
