# ADR-010: YAML Profile + Inventory-Driven Brand Configurability Tooling

**Status**: Accepted  
**Date**: 2026-03-27  
**Deciders**: zlink-cloudtech team

---

## Context

The Agent Skills Platform repository contains hardcoded brand identifiers (organisation name, npm scope, package names, Docker image repository, Helm OCI registry URL, repository URL) scattered across ~15 files. When a downstream team forks or white-labels this platform, they must perform a manual global find-and-replace across all affected files, which is error-prone and cannot be enforced by CI.

Two distinct problems must be solved:

1. **Profile application** — change every brand string in one repeatable, reversible operation.
2. **Governance** — prevent new hardcoded brand identifiers from re-appearing in committed code without being registered in the configurable inventory.

The solution must be transparent to the existing `pnpm build`, `pnpm test`, and `pnpm lint` pipelines, and must not introduce a new publishable package.

## Decision

Introduce a two-file YAML configuration model backed by three TypeScript scripts:

### Configuration Files (repo root)

**`brand.config.yaml`** — defines one or more named brand profiles. Each profile is a flat map of well-known field names to values. An `active` key identifies the currently applied profile.

```yaml
active: zlink-cloudtech

profiles:
  zlink-cloudtech:
    org_name: zlink-cloudtech
    project_name: Agent Skills Platform
    npm_scope: "@zlink-cloudtech"
    npm_cli_package: "@zlink-cloudtech/skillkit"
    npm_registry_package: "@zlink-cloudtech/skills-registry"
    npm_tests_package: "@zlink-cloudtech/skillkit-tests"
    repo_url: https://github.com/zlink-cloudtech/agent-skills
    docker_image: ghcr.io/zlink-cloudtech/skills-registry
    helm_oci_registry: oci://ghcr.io/zlink-cloudtech/charts
    # optional: wiki_url, logo_url, logo_path, maintainer_name, maintainer_url
```

**`brand-inventory.yaml`** — enumerates every repository file that contains a brand-sensitive value, grouped by field name. The rewrite engine uses this inventory to perform safe, targeted substitutions; the governance scanner uses it to verify that any new occurrence of a brand identifier is registered.

```yaml
version: 1
fields:
  - field: org_name
    files:
      - "package.json"
      - ".github/workflows/ci.yml"
      # ...additional mapped files
  - field: npm_cli_package
    files:
      - "cli/package.json"
      - "README.md"
      # ...
```

### Scripts (`scripts/`)

| Script | Invoked via | Purpose |
|--------|-------------|---------|
| `brand-apply.ts` | `pnpm brand:apply` | Load active profile, validate required fields, rewrite all mapped files atomically |
| `brand-preview.ts` | `pnpm brand:preview` | Dry-run: compute diff against active profile without writing any files |
| `brand-check.ts` | `pnpm brand:check` | CI gate: scan changed files for brand identifiers not registered in the inventory |

### Shared Libraries (`scripts/lib/`)

| Module | Purpose |
|--------|---------|
| `brand-config.ts` | Load and validate `brand.config.yaml`; resolve the active profile |
| `brand-inventory.ts` | Load and validate `brand-inventory.yaml`; resolve field→file mappings |
| `brand-rewriter.ts` | Perform literal and pattern-based string substitution with path-safety checks |
| `brand-validators.ts` | Validate required fields, URL format, and repo-relative logo path |
| `brand-cli-options.ts` | Shared Commander.js option parsing for `--profile`, `--dry-run`, `--config`, `--inventory` |
| `brand-output.ts` | Consistent stdout/stderr formatting for all three scripts |

## Rationale

**YAML over JSON or TOML**: YAML supports inline comments, enabling maintainers to annotate each profile field with purpose notes. `js-yaml` is already a transitive dependency of the workspace.

**Two-file separation (profile vs. inventory)**: The profile changes infrequently (once per brand switch). The inventory changes frequently (each time a new file is added that contains a brand string). Separating them allows CI governance (`brand:check`) to run against only the inventory without reloading profile values.

**Literal substitution by default**: Most brand identifiers are unique strings that appear verbatim. Literal matching avoids the complexity of regex escaping. A `pattern` override is available for entries where the value appears only inside a larger syntactic structure.

**Repo-level scripts, not a publishable package**: Brand tooling is a development utility consumed in the same repository, not a distributed library. Adding it as a new pnpm workspace package would require build outputs, declarations, and versioning — overhead inconsistent with its purpose.

**Atomic rewrite with path-safety guard**: The rewriter validates that every target path is inside the repository root before writing, preventing directory-traversal attacks through a malicious `brand-inventory.yaml`.

**CI gate (brand:check)**: A constitution-level governance rule (Principle VI) mandates that all brand identifiers must be registered in the inventory. The `brand:check` script enforces this by scanning only the files changed in the current `git diff HEAD` and reporting any unregistered brand string. This keeps CI exit-time low for typical commits that touch no brand-sensitive files.

## Alternatives Considered

- **Single-file approach (everything in `brand.config.yaml`)**: Embedding file paths in the profile compounds the profile with file-system concerns. Rejected to maintain separation of concerns.
- **Shell `sed` scripts**: Non-portable across macOS and Linux without GNU-sed; fragile with special characters in values; no pre-check capability. Rejected.
- **Dedicated pnpm package (`scripts/brand/`)**: Adds versioning and build overhead for an internal-only tool. Rejected as over-engineering.
- **Environment variable substitution at CI time**: Does not solve the problem for developer-facing files (README, docs) that are read in plain form. Rejected.

## Consequences

- **Positive**: Brand switch is a single-command operation with a preview step; no manual find-and-replace required across the repository.
- **Positive**: CI enforces that no new hardcoded brand identifiers appear outside the inventory, making the configurability guarantee durable.
- **Positive**: Preview mode (`brand:preview`) makes the change set auditable before any file is written.
- **Negative**: Maintainers must keep `brand-inventory.yaml` up to date when adding files that contain brand identifiers; the CI gate provides enforcement but not automatic registration.
- **Negative**: The two-file YAML model is a custom convention that agents and contributors must learn; documented in `docs/configuration.md`.
