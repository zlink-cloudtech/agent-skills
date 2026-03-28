<!--
SYNC IMPACT REPORT
==================
Version change: 1.0.0 → 1.1.0
Modified principles: N/A (amendment adds Principle VI)
Added sections: Principle VI — Brand Configurability
Removed sections: N/A
Templates requiring updates:
  - plan-template.md      ✅ verified — Constitution Check gate present; no conflicts
  - spec-template.md      ✅ verified — user story structure aligns with platform scope
  - tasks-template.md     ✅ verified — Article IV reference consistent with Principle III below
  - AGENTS.md             ✅ verified — brand tooling commands to be added under Common Commands
Deferred items: none
-->

# Agent Skills Platform Constitution

## Core Principles

### I. Monorepo Package Architecture

The platform MUST be organized as a pnpm workspace containing independently publishable
packages. Each package (`cli/`, `backend/`, `tests/`) MUST have a clear, single
responsibility and MUST be buildable and testable in isolation. Cross-package dependencies
MUST be explicit and minimal — the CLI MUST NOT import from `backend/` at runtime.
New shared logic MUST live in a dedicated package rather than being duplicated.

**Rationale**: Independent publishability enables consumers to install only what they need
(`@zlinkcloudtech/skillkit` or `@zlinkcloudtech/skills-registry`) without pulling in
unrelated code.

### II. CLI Interface & Developer Experience

The `skillkit` binary is the primary user-facing surface. All CLI commands MUST:
- Follow the `skillkit <verb> [ref] [flags]` pattern.
- Write success output to stdout and error/diagnostic output to stderr.
- Return non-zero exit codes on any failure.
- Produce human-readable output by default; machine-readable output MUST be available
  via a `--json` flag where appropriate.
- Show clear, actionable error messages — users MUST NOT need to consult documentation
  to understand and fix common errors (token missing, version conflict, unreachable
  registry).

The install-to-first-success flow MUST complete within 2 minutes for a new user.

**Rationale**: The CLI is shipping a developer-productivity product; poor UX defeats
the purpose of the platform.

### III. Integration-Test-First (NON-NEGOTIABLE)

Test-Driven Development MUST be applied to all new features and bug fixes:

1. Write integration tests against the public contract (CLI output / HTTP responses).
2. Confirm tests FAIL (red).
3. Implement only enough code to make them pass (green).
4. Refactor without breaking tests.

Integration tests MUST live in `tests/integration/` and use Vitest. Unit tests are
permitted but do NOT substitute for integration coverage of user stories. No implementation
task is considered complete until its corresponding test passes in CI.

**Rationale**: The platform's value is behavioral (correct CLI output, correct HTTP
responses). Integration tests are the only reliable verification of that behavior.

### IV. Secure by Default

- All write operations on the registry (`POST /skills`) MUST require a valid
  `Authorization: Bearer <token>` header validated against `REGISTRY_TOKEN`.
- Read endpoints MUST be public by default (`REGISTRY_PUBLIC_READ=true`) and MUST
  require auth only when explicitly configured (`REGISTRY_PUBLIC_READ=false`).
- CLI MUST store credentials in `~/.skillkitrc.json` with file-system permissions `600`.
- Credentials MUST NEVER appear in logs, stdout, or error messages.
- Environment variables (`SKILLKIT_TOKEN`, `SKILLKIT_REGISTRY`, `REGISTRY_TOKEN`) take
  priority over config files.

**Rationale**: The registry is a public distribution channel; publishing MUST be
controlled while consumption remains frictionless.

### V. Semver & Immutability

Skills are immutably versioned artifacts:
- Skill identity is `<author>/<name>@<version>` (semver).
- Once a version is published, it MUST NOT be overwritten; the registry MUST return
  `409 Conflict` on duplicate upload attempts.
- Package versions for `cli/` and `backend/` MUST follow semantic versioning:
  MAJOR for breaking API/CLI changes, MINOR for additive changes, PATCH for fixes.
- The `skill.json` `name` field MUST match the `<author>/<skill-name>` format exactly;
  uploads MUST be rejected with a descriptive error if the format is invalid.

**Rationale**: Reproducible installs require immutable artifacts; breaking semver without
a version bump erodes trust in the platform.

### VI. Brand Configurability (Amendment 2026-03-27)

All product and brand identifiers in this repository MUST be configurable:

- Every brand-specific string (organization name, project name, NPM scope, package
  names, repository URL, Docker image, Helm OCI registry, wiki URL, logo reference,
  and maintainer info) MUST be defined in `brand.config.yaml` under a named profile.
- Every file location where a brand identifier appears MUST be registered in
  `brand-inventory.yaml` to make it discoverable and replaceable by the brand tooling.
- New contributions MUST NOT introduce hardcoded brand identifiers unless they are
  simultaneously registered in `brand-inventory.yaml`. Unregistered brand identifiers
  in changed files BLOCK merge via the CI governance check (`pnpm brand:check`).
- Switching brand identity MUST be achievable by running `pnpm brand:apply --profile=<name>`
  followed by `pnpm brand:check` to validate compliance.
- `logo_url` and `logo_path` are mutually exclusive for a given profile; providing both
  is a validation error.

**Rationale**: This platform is designed to be adopted by any organization. Hard-coded brand
identifiers couple the codebase to a single organization and make adoption painful. By making
every brand value a configurable profile field, contributors ensure the platform remains a
reusable foundation for all adopters.

## Technology Constraints

The following technology choices are fixed for this project and MUST NOT be changed
without a constitution amendment:

- **Language**: TypeScript 5.x (strict mode, `target: ES2022`, `module: NodeNext`)
- **Runtime**: Node.js ≥ 20.0.0
- **Package manager**: pnpm ≥ 9.0.0 (workspace mode)
- **HTTP server**: Express ^4.19 with multer ^1.4.5-lts for file upload
- **CLI framework**: Commander.js ^12
- **Terminal color**: chalk ^5 (ESM-only — no CommonJS `require`)
- **Tar packaging**: tar ^7
- **Test framework**: Vitest ^1.6

Third-party dependencies MUST be evaluated for active maintenance and license
compatibility (MIT/Apache-2.0/ISC preferred) before adoption.

## Development Workflow

All non-trivial changes MUST follow the spec-driven development lifecycle:

1. `/speckit.specify` — capture user stories and acceptance criteria
2. `/speckit.plan` — produce technical design and phase breakdown
3. `/speckit.tasks` — generate dependency-ordered task list
4. `/speckit.implement` — execute tasks with TDD (see Principle III)
5. `/speckit.converge` — update documentation and close knowledge gaps

Pull requests MUST:
- Reference the feature branch (`###-feature-name` format).
- Include passing integration tests before merge.
- Pass `pnpm lint` (TypeScript type-check) with zero errors.
- Not suppress linter errors with `// @ts-ignore` or `eslint-disable` without a
  documented justification in the PR description.

## Governance

This constitution supersedes all other project guidelines. Amendments require:

1. A written rationale describing what changed and why.
2. A version bump following semantic versioning rules defined in Principle V.
3. A propagation check across all `.specify/templates/` files and `AGENTS.md`.
4. The `Last Amended` date updated to the amendment date (ISO 8601 `YYYY-MM-DD`).

All pull requests MUST include a "Constitution Check" confirming no principles are
violated. Violations discovered post-merge MUST be resolved in the next PR — they
MUST NOT be deferred indefinitely.

Use `AGENTS.md` as the runtime reference for build commands, environment variables,
and repository structure. The constitution governs _why_; `AGENTS.md` governs _how_.

**Version**: 1.1.0 | **Ratified**: 2026-03-21 | **Last Amended**: 2026-03-27
