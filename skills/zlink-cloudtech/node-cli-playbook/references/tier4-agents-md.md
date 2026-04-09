# AGENTS.md Specification

## Value

AGENTS.md is the AI agent's technical reference. When an agent works on the codebase, it reads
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

## Auto-Generation Strategy

When creating a new project with this blueprint, generate an AGENTS.md skeleton from:

1. `package.json` → Project Overview + Technology Stack
2. `src/commands/` scan → CLI Commands table
3. `routes/*.ts` scan → API Routes table
4. `VERSION` + `scripts/` → Version Management section
5. `.github/workflows/` → CI/CD section
6. Auto-inject Sync Rules templates + Document Sync marker

## Document Sync Marker

Include a commit SHA marker so agents know when AGENTS.md was last reviewed:

```markdown
## Document Sync

<!-- AGENTS_MD_COMMIT: abc1234 -->

This document was last synchronized with commit `abc1234`.
```

When contributing significant changes (new commands, routes, env vars), update the relevant
sections and bump the marker to the new HEAD commit.
