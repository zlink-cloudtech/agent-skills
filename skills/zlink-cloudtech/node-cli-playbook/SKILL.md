---
name: node-cli-playbook
description: Playbook for building production-grade Node.js CLI tools with TypeScript (ESM + Commander.js + Vitest). Use when (1) scaffolding a new CLI project from scratch, (2) adding interactive prompts, error handling, or config persistence to an existing CLI, (3) setting up monorepo structure with CI/CD and version management, (4) implementing shell completion, auto-updates, or a private registry backend, (5) creating an AGENTS.md for AI agent collaboration. Provides progressive 4-tier adoption — start with Tier 1 foundations and add tiers as the project grows.
---

# Node CLI Playbook

Proven patterns for building Node.js CLI tools. Adopt only what you need.

## Tier Map

| Tier | When | Modules | References |
|------|------|---------|------------|
| **1 — Foundation** | Every CLI | ESM, Commander, Interactive UX, Errors, Config, Tests | `references/tier1-*.md` |
| **2 — Engineering** | Team / Monorepo | Monorepo, Code quality, Version sync, CI/CD, Sandbox | `references/tier2-*.md` |
| **3 — Optional** | As needed | Auto-update, Shell completion, Private registry, Brand | `references/tier3-*.md` |
| **4 — AI Collab** | Agent-driven dev | AGENTS.md specification | [references/tier4-agents-md.md](references/tier4-agents-md.md) |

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

## Tier 1 — Foundation

### 1. ESM + TypeScript

**Key rules** — see [references/tier1-esm.md](references/tier1-esm.md) for full details:

- `"type": "module"` in all package.json
- Imports MUST use `.js` extension: `import { foo } from "./lib/bar.js"`
- No `__dirname` — use `import.meta.url` + `fileURLToPath()`
- bin entry: `#!/usr/bin/env node` + `import("../dist/index.js")`
- postinstall scripts remain CJS (`require()`)

### 2. Commander.js Patterns

One file per subcommand with `register<Cmd>(program)` pattern:

```typescript
// commands/foo.ts
import type { Command } from "commander";
export function registerFoo(program: Command): void {
  program
    .command("foo <arg>")
    .description("Do foo")
    .option("--verbose", "Verbose output")
    .action(async (arg: string, opts) => { /* ... */ });
}
```

See [references/tier1-commander.md](references/tier1-commander.md) for nested commands, ref parsing, and local ref prefix.

### 3. Interactive UX

```typescript
import { select, checkbox, confirm } from "@inquirer/prompts";
import figlet from "figlet";
import chalk from "chalk";

// ASCII header
process.stdout.write(chalk.cyan(figlet.textSync("MyTool", { font: "Standard" })) + "\n");

// Single select
const choice = await select({ message: "Pick:", choices: [...] });

// Multi-select with validation
const items = await checkbox({
  message: "Select (space=toggle, enter=confirm):",
  choices,
  validate: (v) => v.length === 0 ? "Select at least one" : true,
});
```

For multi-step wizards use explicit state machines — see [references/tier1-interactive.md](references/tier1-interactive.md).

### 4. Error Handling

**Core rules** — see [references/tier1-errors.md](references/tier1-errors.md):

- **Never** call `process.exit()` — set `process.exitCode = 1` and return
- Catch `ExitPromptError` (from @inquirer/prompts) → silent exit code 0
- Batch operations: collect successes/failures, print summary, set exitCode if any failed
- Parallel download + serial metadata write (two-phase) for concurrent batch operations
- Backend graceful shutdown: `process.on("SIGTERM", () => server.close(...))`

### 5. Config Persistence

Priority: **env vars > `~/.mytoolrc.json` > defaults**. File mode always `0o600`.

```typescript
export function readConfig(): Required<CliConfig> { /* merge env + file + defaults */ }
export function writeConfig(patch: Partial<CliConfig>): void { /* merge + writeFileSync mode 0o600 */ }
```

**Critical — call `readConfig()` early in `index.ts`** (before `parseAsync`), not only inside
command actions. The `env` field in the rc file injects env vars into `process.env` as a side
effect of `readConfig()`. If `readConfig()` is never called before `parseAsync`, those env vars
are never injected and config-file `env` has no effect on program behavior.

```typescript
// index.ts — correct pattern
import { readConfig } from "./lib/config-file.js";

await readConfig(); // ← injects env vars into process.env early

const program = new Command();
// ... register commands ...
await program.parseAsync(process.argv);
```

See [references/tier1-config.md](references/tier1-config.md) for type definitions, postinstall bootstrap, and config subcommand patterns.

> **Note**: The base config template (`cli-config-file.ts`) includes only `token` and `env`.
> Registry, release token, and auto-update fields are added only when `--with-backend` is used.
> See [references/tier1-config.md § Registry Extension](references/tier1-config.md) for the
> full field set.

### 6. Testing (Vitest)

```typescript
describe("my-tool foo", () => {
  const { getPath } = useTempDir();
  it("does foo", async () => {
    let output = "";
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((c) => {
      output += String(c); return true;
    });
    await fooAction(getPath());
    expect(output).toMatch(/expected/);
    spy.mockRestore();
  });
});
```

See [references/tier1-testing.md](references/tier1-testing.md) for vitest config, useTempDir, and startMockServer helpers.

## Tier 2 — Engineering

Adopt when the project grows to a team/monorepo context.

| Module | Reference |
|--------|-----------|
| Monorepo (pnpm workspace, package roles, root scripts) | [references/tier2-monorepo.md](references/tier2-monorepo.md) |
| Code quality (ESLint flat + Prettier + markdownlint + hooks) | [references/tier2-quality.md](references/tier2-quality.md) |
| Version management (VERSION → bump/sync/check) | [references/tier2-versioning.md](references/tier2-versioning.md) |
| CI/CD (CI → Release → Publish, GH_PAT for tag triggers) | [references/tier2-cicd.md](references/tier2-cicd.md) |
| Dev sandbox (Docker E2E, content-hash cache, seed data) | [references/tier2-sandbox.md](references/tier2-sandbox.md) |

## Tier 3 — Optional Modules

Enable only when the specific capability is needed.

| Module | Reference |
|--------|-----------|
| Auto-update (plugin registry, github-release + npm-registry) | [references/tier3-auto-update.md](references/tier3-auto-update.md) |
| Shell completion (embedded bash/zsh/fish scripts) | [references/tier3-completion.md](references/tier3-completion.md) |
| Private registry (Express + multer, auth, file storage) | [references/tier3-registry.md](references/tier3-registry.md) |
| Brand system (profile-based find-replace + symlinks) | [references/tier3-brand.md](references/tier3-brand.md) |

## Tier 4 — Agent Instruction File

The scaffold generates `AGENTS.md` (or `CLAUDE.md` when `--agent claude` is used) automatically.
The file includes:
- Lint sync rule (always)
- Shell completion sync rule (when `--with-completion` is used)

To inject the completion sync rule after initial scaffold, add `--with-completion` on the next
scaffold run, or copy the template from [references/tier3-completion.md](references/tier3-completion.md).

See [references/tier4-agents-md.md](references/tier4-agents-md.md) for the recommended document
structure, agent file naming, conditional sync rules (the most valuable part), and auto-generation
strategy.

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
