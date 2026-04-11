---
name: node-cli-playbook
description: Playbook for building production-grade Node.js CLI tools with TypeScript (ESM + Commander.js + Vitest). Use when (1) scaffolding a new CLI project from scratch, (2) adding interactive prompts, error handling, or config persistence to an existing CLI, (3) setting up monorepo structure with CI/CD and version management, (4) implementing shell completion, auto-updates, or a private registry backend, or (5) running a guided init to scaffold a verified, zero-failure project skeleton from a natural-language description. Provides progressive 4-tier adoption — start with Tier 1 foundations and add tiers as the project grows. NOT for: Python/Go/Rust CLI tools, Deno or Bun runtimes, or non-Commander CLI frameworks (yargs, oclif, meow).
---

# Node CLI Playbook

Proven patterns for building Node.js CLI tools. Adopt only what you need.

## Tier Map

| Tier | When | Modules | References |
|------|------|---------|------------|
| **1 — Foundation** | Every CLI | ESM, Commander, Interactive UX, Errors, Config, Tests | `references/tier1-*.md` |
| **2 — Engineering** | Team / Monorepo | Monorepo, Code quality, Version sync, CI/CD, Sandbox, Docs | `references/tier2-*.md` |
| **3 — Optional** | As needed | Auto-update, Shell completion, Private registry, Brand | `references/tier3-*.md` |
| **4 — AI Collab** | Agent-driven dev | AGENTS.md specification | [references/tier4-agents-md.md](references/tier4-agents-md.md) |

## Module Adoption Triggers

Use this table to decide which reference files to load **before** reading full details.
Match the project's current characteristics against the trigger column.

| Project Characteristic | Module | Reference |
|------------------------|--------|-----------|
| Team project, needs user/dev docs beyond README | Documentation | [tier2-docs.md](references/tier2-docs.md) |
| CLI project needs isolated E2E test env (completion, global install) | Docker Sandbox (core) | [tier2-sandbox.md](references/tier2-sandbox.md) |
| Above + has Express backend, needs upload/download/list e2e testing | Registry Sandbox extension | [tier2-sandbox-registry.md](references/tier2-sandbox-registry.md) |
| Above + has Helm chart (`charts/`), needs K8s validation | Kind Sandbox extension | [tier2-sandbox-kind.md](references/tier2-sandbox-kind.md) |
| CLI is distributed publicly, needs silent upgrade check | Auto-update | [tier3-auto-update.md](references/tier3-auto-update.md) |
| CLI has many subcommands, users want shell Tab-completion (incl. Windows postinstall auto-registration) | Shell completion | [tier3-completion.md](references/tier3-completion.md) |
| CLI needs a private artifact registry backend | Private registry | [tier3-registry.md](references/tier3-registry.md) |
| Product needs white-labeling or multi-brand support | Brand system | [tier3-brand.md](references/tier3-brand.md) |

## Quick Start — Scaffold a New Project

Run the scaffold script to generate a project skeleton:

```bash
bash scripts/scaffold.sh \
  --name my-tool \
  --scope @myorg \
  --output ./my-tool \
  --with-backend \
  --with-tests
```

Optional flags:

| Flag | Default | Description |
|------|---------|-------------|
| `--agent <agent>` | `copilot` | Target AI agent: `copilot`/`roo` → `AGENTS.md`, `claude` → `CLAUDE.md` |
| `--with-completion` | off | Inject shell completion sync rule into the agent instruction file |
| `--with-backend` | off | Include Express backend package + full registry config |
| `--with-tests` | off | Include Vitest tests package |
| `--no-docs` | off | Skip `docs/` directory generation |

Generated structure:

```
my-tool/
├── VERSION               # Single source of truth for version
├── AGENTS.md             # AI agent instruction file (CLAUDE.md for --agent claude)
├── tsconfig.base.json    # Shared TS config (ES2022, NodeNext, strict)
├── eslint.config.mjs     # ESLint flat config
├── pnpm-workspace.yaml   # Workspace definition
├── package.json          # Root scripts (build, test, lint, clean)
├── scripts/              # version-bump.sh, version-sync.sh, check-versions.sh, pre-commit.sh
├── cli/
│   ├── bin/my-tool.js    # Shebang + dynamic import
│   ├── scripts/postinstall.js
│   ├── mytoolrc.default.json
│   └── src/
│       ├── index.ts      # Commander root + command registration
│       ├── commands/     # One file per subcommand
│       ├── lib/          # Shared utils (no Commander deps)
│       └── types/        # Type definitions + parsers
├── docs/                 # (unless --no-docs)
│   ├── quickstart.md     # Install + 5-min walkthrough
│   ├── configuration.md  # Env vars, config file, priority
│   ├── dev.md            # Build, test, contribute
│   └── api-reference.md  # (if --with-backend)
├── backend/              # (if --with-backend)
│   ├── Dockerfile
│   └── src/
│       ├── index.ts      # HTTP bootstrap + SIGTERM
│       ├── app.ts        # Express factory
│       └── ...
└── tests/                # (if --with-tests)
    ├── vitest.config.ts
    ├── helpers/
    └── integration/
```

After scaffolding: `cd my-tool && pnpm install && pnpm build && pnpm test`

## Guided Init Protocol

Activate when the user says "initialize", "scaffold", "set up", "create a new CLI project", provides a project description and requests project creation, or uses a trigger phrase such as "帮我初始化" or "搭建骨架".

**Do not run `scaffold.sh` immediately.** Execute the six-phase protocol below to produce a verified, zero-failure project skeleton.

---

### Phase A — Requirements Interview

**Step 1 — Parse signals from the user's description before asking questions:**

| Keyword / phrase in description | Implied decision |
|---------------------------------|-----------------|
| "upload", "download", "registry", "server", "backend", "API" | Q6 `--with-backend` = yes |
| "tab completion", "shell completion", "bash", "zsh", "fish" | Q9 `--with-completion` = yes |
| "minimal", "simple", "lightweight", "小工具" | Q10–Q11 default = no |
| "team project", "CI/CD", "E2E test", "pipeline" | Q10 Docker sandbox = suggest yes |
| Explicit subcommand names (e.g. "deploy", "build", "sync") | Collect for Phase D stub creation |

**Step 2 — Ask in two batches.** Pre-fill inferred values; ask the user to confirm or override.

**Batch 1 — Identity (always required):**

| # | Question | Maps to | Default |
|---|----------|---------|---------|
| Q1 | Project name (kebab-case, e.g. `deploy-tool`) | `--name` | — required |
| Q2 | npm scope (e.g. `@myorg`) | `--scope` | — required |
| Q3 | Output directory | `--output` | `./<name>` |
| Q4 | One-sentence description of the CLI's purpose (also used to extract subcommand candidates) | `package.json` description + Phase D stubs | — required |
| Q5 | Target AI agent for the instruction file (`copilot` / `claude` / `roo`) | `--agent` | `copilot` |

**Batch 2 — Module selection (pre-fill inferred answers; confirm or override):**

| # | Question | Maps to | Default |
|---|----------|---------|---------|
| Q6 | Include Express backend package? | `--with-backend` | no |
| Q7 | Include Vitest integration-tests package? | `--with-tests` | yes |
| Q8 | Generate `docs/` directory? | omit `--no-docs` | yes |
| Q9 | Add shell completion (bash/zsh/fish/powershell)? | `--with-completion` | no |
| Q10 | Add Docker sandbox for isolated E2E testing? | Phase D: [tier2-sandbox.md](references/tier2-sandbox.md) | no |
| Q11 | *(only if Q6 = yes AND Q10 = yes)* Add Kind/K8s sandbox extension? | Phase D: [tier2-sandbox-kind.md](references/tier2-sandbox-kind.md) | no |

**Skip rules:**
- Q11 is only asked when both Q6 = yes and Q10 = yes.
- If the user said "minimal" or "simple", default Q9–Q11 to no.

---

### Phase B — Confirmation

Present a summary before running anything:

```
Project:      my-tool  (@myorg/my-tool)
Output:       ./my-tool
Agent file:   AGENTS.md  (copilot)
Description:  "A CLI for deploying apps to Kubernetes"
Stubs:        deploy, rollback, status  ← extracted from description

Scaffold flags:
  bash scripts/scaffold.sh \
    --name my-tool --scope @myorg --output ./my-tool \
    --agent copilot --with-backend --with-tests

Post-scaffold:
  D1 subcommand stubs: deploy, rollback, status
  D2 Docker sandbox
```

Ask the user to confirm or adjust. Do not proceed until confirmed.

---

### Phase C — Scaffold Execution

Run from the playbook's `scripts/` directory (adjust path as needed):

```bash
bash <skill-dir>/scripts/scaffold.sh \
  --name <name> \
  --scope <scope> \
  [--output <output>] \
  [--agent <agent>] \
  [--with-backend] \
  [--with-tests] \
  [--with-completion] \
  [--no-docs]
```

Include `--no-docs` only when Q8 = no. Include each other optional flag only when the corresponding question was answered yes. After the script exits, verify the output directory exists and contains expected top-level files (`VERSION`, `package.json`, `pnpm-workspace.yaml`, `cli/`).

---

### Phase D — Post-Scaffold Enhancements

Apply in tier order after `scaffold.sh` completes.

**D1 — Subcommand stubs** *(for each name collected in Phase A — always apply when names were found)*

For each subcommand `<cmd>`, create `cli/src/commands/<cmd>.ts`:

```typescript
// Example for command "deploy" → file deploy.ts, function registerDeploy
import type { Command } from "commander";

export function registerDeploy(program: Command): void {
  program
    .command("deploy")
    .description("TODO: describe deploy")
    .action(async () => {
      console.log("deploy: not yet implemented");
    });
}
```

Naming convention: function `register<Cmd>` where `<Cmd>` is PascalCase of the command name (e.g. `deploy` → `registerDeploy`, file `deploy.ts`).

Then in `cli/src/index.ts`, add the import at the top and call before `await program.parseAsync(process.argv)`:

```typescript
import { registerDeploy } from "./commands/deploy.js";
// …
registerDeploy(program);
```

Each stub must compile cleanly — no `any`, no unused imports.

**D2 — Docker Sandbox** *(if Q10 = yes)*

Read [references/tier2-sandbox.md](references/tier2-sandbox.md) in full, then implement the `sandbox/` directory and `sandbox/sandbox.sh` entry-point in the generated project.

**D3 — Kind/K8s sandbox extension** *(if Q11 = yes)*

Read [references/tier2-sandbox-kind.md](references/tier2-sandbox-kind.md) in full, then extend the sandbox with Kind cluster provisioning.

---

### Phase E — Full Verification

Run inside `<output>/`. **Every applicable step must exit 0 before Phase F.** On any failure: diagnose → fix files in the generated project → re-run the failing step → confirm it now passes. Do not skip steps.

| Step | Command | Required when |
|------|---------|---------------|
| Install | `pnpm install` | always |
| Build | `pnpm build` | always |
| Type-check | `pnpm lint` | always |
| ESLint | `pnpm lint:eslint` | always |
| Prettier | `pnpm lint:prettier` | always |
| Markdown | `pnpm lint:md` | always |
| Tests | `pnpm test` | `--with-tests` was included |
| Sandbox smoke | `bash sandbox/sandbox.sh` | D2 was applied |
| Kind smoke | Kind cluster creation test | D3 was applied |

Declare the scaffold complete only when the full applicable set passes.

---

### Phase F — Summary

Report to the user:

- **Packages created:** paths of `cli/`, `backend/` (if included), `tests/` (if included)
- **Subcommand stubs:** path of each `cli/src/commands/<cmd>.ts` created in D1
- **Enabled modules by tier:**
  - Tier 1: Foundation (always)
  - Tier 2: list of enabled — documentation, tests, backend, sandbox, Kind
  - Tier 3: list of enabled — shell completion
  - Tier 4: agent instruction file (`AGENTS.md` / `CLAUDE.md`)
- **Available for later adoption:** auto-update, brand system, private registry, registry sandbox
- **Key files to edit first:**
  - `cli/src/commands/<cmd>.ts` → implement stub business logic
  - `cli/src/index.ts` → register additional subcommands
  - `<AGENT_FILE>` → add project-specific sync rules
- **Run next:** `cd <output> && pnpm install && pnpm build`

---

## Tier 1 — Foundation

### 1. ESM + TypeScript

**Key rules** — see [references/tier1-esm.md](references/tier1-esm.md) for full details:

- `"type": "module"` in all package.json
- Imports MUST use `.js` extension: `import { foo } from "./lib/bar.js"`
- No `__dirname` — use `import.meta.url` + `fileURLToPath()`
- bin entry: `#!/usr/bin/env node` + `import("../dist/index.js")`
- postinstall scripts remain CJS (`require()`)

### 2. Commander.js Patterns

One file per subcommand with `register<Cmd>(program)` pattern.
See [references/tier1-commander.md](references/tier1-commander.md) for entry point setup, nested commands, ref parsing, and local ref prefix.

### 3. Interactive UX

Use `@inquirer/prompts` (select, checkbox, confirm) + `figlet` for ASCII headers + `chalk` for colors.
For multi-step wizards use explicit state machines.
See [references/tier1-interactive.md](references/tier1-interactive.md) for prompt examples, header rendering, and state machine pattern.

### 4. Error Handling

**Core rules** — see [references/tier1-errors.md](references/tier1-errors.md):

- **Never** call `process.exit()` — set `process.exitCode = 1` and return
- Catch `ExitPromptError` (from @inquirer/prompts) → silent exit code 0
- Batch operations: collect successes/failures, print summary, set exitCode if any failed
- Parallel download + serial metadata write (two-phase) for concurrent batch operations
- Backend graceful shutdown: `process.on("SIGTERM", () => server.close(...))`

### 5. Config Persistence

Priority: **env vars > `~/.mytoolrc.json` > defaults**. File mode always `0o600`.

**Critical — call `readConfig()` early in `index.ts`** (before `parseAsync`), not only inside
command actions. The `env` field in the rc file injects env vars into `process.env` as a side
effect of `readConfig()`. If `readConfig()` is never called before `parseAsync`, those env vars
are never injected and config-file `env` has no effect on program behavior.

See [references/tier1-config.md](references/tier1-config.md) for full implementation, type definitions, postinstall bootstrap, and config subcommand patterns.
Base config template: `assets/templates/cli-config-file.ts`. Registry extension: `assets/templates/cli-config-registry.ts`.

### 6. Testing (Vitest)

One test file per user story. Use `useTempDir()` for auto-cleaned temp dirs and `vi.spyOn(process.stdout, "write")` for output capture.
See [references/tier1-testing.md](references/tier1-testing.md) for vitest config, useTempDir, startMockServer, and stdout capture patterns.

## Tier 2 — Engineering

Adopt when the project grows to a team/monorepo context.

| Module | Reference |
|--------|-----------|
| Monorepo (pnpm workspace, package roles, root scripts) | [references/tier2-monorepo.md](references/tier2-monorepo.md) |
| Code quality (ESLint flat + Prettier + markdownlint + hooks) | [references/tier2-quality.md](references/tier2-quality.md) |
| Version management (VERSION → bump/sync/check) | [references/tier2-versioning.md](references/tier2-versioning.md) |
| CI/CD (CI → Release → Publish, GH_PAT for tag triggers) | [references/tier2-cicd.md](references/tier2-cicd.md) |
| Documentation (standard doc set, naming, format templates) | [references/tier2-docs.md](references/tier2-docs.md) |
| Dev sandbox — Docker core (E2E container, content-hash cache, seed data) | [references/tier2-sandbox.md](references/tier2-sandbox.md) |
| Dev sandbox — Kind extension (Helm/K8s, kubeconfig injection, air-gap binaries) | [references/tier2-sandbox-kind.md](references/tier2-sandbox-kind.md) |

## Tier 3 — Optional Modules

Enable only when the specific capability is needed.

| Module | Reference |
|--------|-----------|
| Auto-update (plugin registry, github-release + npm-registry) | [references/tier3-auto-update.md](references/tier3-auto-update.md) |
| Shell completion (embedded bash/zsh/fish/powershell scripts) | [references/tier3-completion.md](references/tier3-completion.md) |
| Private registry (Express + multer, auth, file storage) | [references/tier3-registry.md](references/tier3-registry.md) |
| Brand system (profile-based find-replace + symlinks) | [references/tier3-brand.md](references/tier3-brand.md) |

## Tier 4 — Agent Instruction File

The scaffold generates `AGENTS.md` (or `CLAUDE.md` when `--agent claude` is used) automatically.
For document structure, agent file naming, and auto-generation strategy, see
[references/tier4-agents-md.md](references/tier4-agents-md.md).

### Sync Rules

A **sync rule** is an instruction block placed in `AGENTS.md` / `CLAUDE.md` that tells an AI agent:
"when you change X, you **must** also update Y **in the same commit**."
Sync rules prevent documentation drift and enforce cross-artifact consistency.

#### Canonical Format

Every sync rule follows this exact markup structure:

```markdown
> **IMPORTANT — <Name> sync rule:** <one sentence describing when the rule fires and the policy>:
>
> | Change | What to update in `<file>` |
> |--------|----------------------------|
> | <trigger description> | <what to do> |
> | <trigger description> | <what to do> |
>
> [Optional: enforcement note, e.g. "Always add a test for..."]
```

Format rules:
- Header uses `**IMPORTANT — <Name> sync rule:**` — bold, Title Case name, colon at end
- Every line (including blank separator lines) starts with `> `
- The change table always uses `| Change | What to update in \`<file>\` |` as headers

#### Built-In Sync Rules

The two rules below are included automatically by the scaffold. Copy them verbatim into the
`## Sync Rules` section of your `AGENTS.md` / `CLAUDE.md`.

**Lint Sync Rule** — always included. Keeps `scripts/pre-commit.sh` in sync with `lint:*` scripts.

```markdown
> **IMPORTANT — Lint sync rule:** `scripts/pre-commit.sh` runs **all** lint scripts
> defined in the root `package.json`. Whenever a lint script is **added or removed**
> from `package.json` (i.e. any script matching the `lint:*` pattern), the
> `pre-commit.sh` file **must be updated in the same commit** to add or remove the
> corresponding step.
>
> | `package.json` script | `pre-commit.sh` step |
> |-----------------------|----------------------|
> | `pnpm lint` | TypeScript type-check (`tsc --noEmit`) |
> | `pnpm lint:eslint` | ESLint code quality check |
> | `pnpm lint:prettier` | Prettier format check |
> | `pnpm lint:md` | Markdown lint (`markdownlint-cli2`) |
```

**Shell Completion Sync Rule** — included when `cli/src/commands/completion.ts` exists (`--with-completion` at
scaffold time, or injected later). Keeps the embedded bash/zsh/fish/powershell scripts in sync with the CLI surface.

```markdown
> **IMPORTANT — Shell completion sync rule:** `cli/src/commands/completion.ts` contains
> the embedded bash, zsh, fish, and powershell completion scripts. Whenever a CLI command
> or option is **added, removed, or renamed**, the completion scripts **must be updated in
> the same commit**:
>
> | Change | What to update in `completion.ts` |
> |--------|-----------------------------------|
> | New subcommand added | Add to `commands` variable (bash), `_describe` list (zsh), `complete … -a <cmd>` lines (fish) |
> | New option on a subcommand | Add to the `case` block (bash), `_arguments` list (zsh), `complete … -l <opt>` lines (fish); if it takes a value, also handle `prev` matching (bash) |
> | Option removed or renamed | Remove/rename in all three shell blocks and update `_filter_used_options` (bash) / `__fish_option_seen` guards (fish) |
> | Subcommand removed | Remove its `case` entry (bash), `args` block (zsh), and all related fish `complete` lines |
>
> Always update the corresponding test in `tests/integration/completion.test.ts`
> to assert the new flag/command is present in all affected shell scripts.
```

#### Custom Sync Rules

Add these when the corresponding artifact exists in the project:

| Feature | Condition | Trigger | Sync target |
|---------|-----------|---------|-------------|
| Project docs (`docs/` dir) | `docs/` directory exists | Command/config/env var/route added or removed | `quickstart.md`, `configuration.md`, `api-reference.md` in `docs/` |
| User-facing docs skill | A skill under `skills/` documents the CLI | Command/config/env var added or removed | `SKILL.md` + `references/cli-commands.md` in the skill |
| Developer guide skill | A skill documents a plugin API | Plugin interface modified | Interface tables and code examples in the guide skill |
| Skill content | Any skill under `skills/` or `skills.local/` | Any modification | Bump `version` in `skill.json` (patch / minor / major) |
| Brand profiles | `brand.config.yaml` + `brand-inventory.yaml` exist | Profile field added or removed | Run `brand:apply` after the field change |

## Dependency Quick Reference

### CLI Runtime

| Package | Version | Purpose |
|---------|---------|---------|
| commander | ^12 | CLI framework |
| @inquirer/prompts | ^7.5 | Interactive prompts (ESM) |
| chalk | ^5.3 | Terminal colors (ESM-only) |
| figlet | ^1.7 | ASCII art headers |
| js-yaml | ^4.1 | YAML parsing |
| tar | ^7.4 | Tarball pack/unpack |

### Backend Runtime

| Package | Version | Purpose |
|---------|---------|---------|
| express | ^4.19 | HTTP framework |
| multer | ^1.4.5-lts | File upload (10 MB limit) |
| semver | ^7.6 | Version sorting |
| dotenv | ^17 | Env loading |

### Dev Dependencies

| Package | Purpose |
|---------|---------|
| typescript ^5.4 | Type system |
| vitest ^1.6 | Test framework |
| eslint ^9 (flat config) | Code quality |
| prettier ^3 | Formatting |
| markdownlint-cli2 | Markdown lint |
| tsx ^4 | TypeScript direct execution |
