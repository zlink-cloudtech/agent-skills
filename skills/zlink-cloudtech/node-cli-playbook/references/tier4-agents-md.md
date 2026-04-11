# AGENTS.md Specification

## Contents

- Agent-Specific File Naming
- Value
- Recommended Sections
- Sync Rules — The Most Valuable Part
- Auto-Generation Strategy
- Document Sync Marker

## Agent-Specific File Naming

The agent instruction file name depends on which AI agent the project targets:

| Agent | File |
|-------|------|
| Claude | `CLAUDE.md` |
| Copilot, Roo, and all others | `AGENTS.md` |

When scaffolding with `scripts/scaffold.sh`:

- `--agent claude` → generates `CLAUDE.md`
- `--agent copilot` (default), `--agent roo`, or any other value → generates `AGENTS.md`

The content and structure is the same regardless of the file name.

## Value

AGENTS.md (or CLAUDE.md) is the AI agent's technical reference. When an agent works on the codebase, it reads
this file to:

- **Understand the big picture**: tech stack, directory structure, module roles
- **Follow conventions**: error handling, test patterns, config priority
- **Know sync rules**: which related files must be updated when code changes
- **Quick-reference**: env vars, CLI commands, API routes

## Recommended Sections

```markdown
# AGENTS.md — <Project Name>

## Project Overview        # publishable packages (name + dir + description)
## Technology Stack        # category / choice / version
## Repository Structure    # tree diagram + annotations
## Key Conventions         # manifest format, config priority, auth model
## CLI Commands            # command / description / key options
## API Routes              # method / path / auth / description (if backend)
## Sync Rules              # ← most valuable! change type → files to sync
## Integration Tests       # test file / coverage
## CI/CD & Deployment      # workflow chain + Git hooks
## Environment Variables   # var / package / default / description
## Common Commands         # dev command quick reference
## Document Sync           # sync marker (commit SHA) + update guide
```

## Sync Rules — The Most Valuable Part

Sync Rules tell the agent "when you modify X, you MUST also modify Y in the same commit":

```markdown
> **IMPORTANT — Shell Completion sync rule:** Whenever a CLI command or option
> is **added, removed, or renamed**, the completion scripts **must be updated
> in the same commit**:
>
> | Change | What to update in `completion.ts` |
> |--------|-----------------------------------|
> | New subcommand | Add to bash `commands`, zsh `_describe`, fish `complete` |
> | New option      | Add to bash `case`, zsh `_arguments`, fish `complete -l` |
```

### Common Sync Rule Templates

| Rule | Trigger | Sync Target |
|------|---------|-------------|
| **Lint Sync** | Add/remove `lint:*` script | `scripts/pre-commit.sh` |
| **Shell Completion** | Add/remove command/option | `completion.ts` bash/zsh/fish + tests |
| **User Docs** | Add/remove command/config/env var | Corresponding skill or docs |
| **Plugin Docs** | Modify plugin API interface | Developer guide skill |

### Conditional Sync Rules

Some sync rules only apply when specific Tier 3 modules are enabled. Add these to the agent
instruction file when the corresponding feature is present in the project:

| Feature | Condition | What to add |
|---------|-----------|-------------|
| Shell Completion | `cli/src/commands/completion.ts` exists | Shell Completion sync rule — auto-injected via `--with-completion` at scaffold time |
| Registry Docs | User-facing docs skill / `docs/` dir exists | Docs sync rule: command/config/env changes → update docs |
| Auto-Update Docs | Plugin developer guide exists | Developer guide sync rule: plugin API changes → update guide |
| Brand System | `brand.config.yaml` + `brand-inventory.yaml` exist | Brand profile sync rule: field changes → run `brand:apply` |

> **`--with-completion` shortcut**: When scaffolding with `scripts/scaffold.sh --with-completion`,
> the Shell Completion sync rule is automatically injected into the generated agent instruction
> file, enclosed in sentinel comments that are stripped during scaffold processing.

## Auto-Generation Strategy

When creating a new project with this blueprint, generate an `AGENTS.md` (or `CLAUDE.md`) skeleton:

1. `package.json` → Project Overview + Technology Stack
2. `src/commands/` scan → CLI Commands table
3. `routes/*.ts` scan → API Routes table (if backend present)
4. `VERSION` + `scripts/` → Version Management section
5. `.github/workflows/` → CI/CD section
6. Auto-inject base Sync Rules + Document Sync marker
7. `--with-completion` flag → inject Shell Completion sync rule block

**File name**: use `--agent` flag to control output file name (`claude` → `CLAUDE.md`, others → `AGENTS.md`).

## Document Sync Marker

Include a commit SHA marker so agents know when the instruction file was last reviewed:

```markdown
## Document Sync

<!-- AGENTS_MD_COMMIT: abc1234 -->

This document was last synchronized with commit `abc1234`.
```

When contributing significant changes (new commands, routes, env vars), update the relevant
sections in `AGENTS.md` (or `CLAUDE.md`) and bump the marker to the new HEAD commit.
