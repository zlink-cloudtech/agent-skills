---
name: skillkit-guide
description: Guide for AI agents to fluently use the skillkit CLI tool. Use when users want to (1) install or configure skillkit, (2) discover, download, or manage skills from the registry, (3) create and publish a new skill, (4) batch-install skills via .skillkit.yaml sync, or (5) understand the skill manifest format and project structure. This skill covers the complete skillkit workflow end-to-end.
---

# Skillkit Guide

`skillkit` is a CLI for discovering, downloading, creating, and publishing agent skills to a central registry. Skills are modular knowledge packages that extend AI agent capabilities.

## Quick Setup

```bash
# Install globally (requires GitHub Package Registry auth — see references/configuration.md)
npm install -g @zlink-cloudtech/skillkit@latest
```

`~/.skillkitrc.json` is created automatically during install with the default registry pre-configured. No extra setup is required for read-only usage.

To upload skills or authenticate with a private registry, run:

```bash
# Set auth token (upload)
skillkit config set-token <your-token>

# Override registry URL (optional)
skillkit config set-registry https://registry.skills.zlink.dev
```

Config is stored at `~/.skillkitrc.json` (mode 600). Use `skillkit config show` to inspect the current config. Environment variables override file config:
- `SKILLKIT_REGISTRY` — registry URL
- `SKILLKIT_TOKEN` — upload auth token
- `SKILLKIT_RELEASE_TOKEN` — GitHub Releases API bearer token (for private repos)

## Core Workflows

### Discover & Download Skills

```bash
# List all skills (optionally filter by name or tag)
skillkit list
skillkit list --search mcp

# Show versions and metadata for a skill
skillkit show anthropics/mcp-builder

# Download and install a skill (default: GitHub Copilot path)
skillkit download anthropics/mcp-builder
skillkit download anthropics/mcp-builder@1.2.0   # pinned version
skillkit download anthropics/mcp-builder --agent claude
skillkit download anthropics/mcp-builder --output ./my-skills/
```

**Agent install paths** (configurable with `--agent` or `--output`):

| `--agent` | Install path |
|-----------|-------------|
| `copilot` (default) | `.github/skills/<author>/<name>/` |
| `claude` | `.claude/skills/<author>/<name>/` |
| `roo` | `.roo/skills/<author>/<name>/` |

> [!NOTE]
> Use `--force` to overwrite an already-installed skill.

### Create & Publish a Skill

```bash
# Scaffold a new skill project in ./my-skill/
skillkit init my-skill

# Edit skill.json and SKILL.md, then publish
skillkit upload ./my-skill
```

`skillkit init` creates only `skill.json` (with `"draft": true`). It does **not** create or overwrite `SKILL.md`, so any existing content is preserved. If `skill.json` already exists, the CLI prompts for confirmation before overwriting; pass `--force` to skip the prompt.

Remove or set `"draft": false` before uploading to production.

### Batch Install via Sync

```bash
# Create .skillkit.yaml template
skillkit sync init

# Add a skill dependency to .skillkit.yaml
skillkit add anthropics/mcp-builder@1.0.0
skillkit add anthropics/skill-creator --agent claude   # per-skill agent override

# Install all skills listed in .skillkit.yaml
skillkit sync
skillkit sync --force    # reinstall even if already present
```

See references/sync-yaml.md for `.skillkit.yaml` format.

### Working with Local Skills

Projects can maintain a `skills.local/` directory for skills that should not be published to the registry — organization-private instructions, work-in-progress, or project-specific customizations.

**Directory convention:**
```
skills.local/
├── my-tool/
│   ├── skill.json    ← required manifest (name, version, description, author, tags, license)
│   └── SKILL.md      ← AI instructions
└── another-skill/
    ├── skill.json
    └── SKILL.md
```

**`local:` ref format:** Use `local:<dirName>` wherever a skill ref is accepted. The `<dirName>` is the **directory name** under `skills.local/` — not the `name` field in `skill.json`.

**Key behaviors:**
- `skillkit list` — local skills appear first with a `[local]` badge; draft local skills (`"draft": true`) show `[draft]` annotation; registry unreachable → shows local skills + stderr warning (exit 0)
- `skillkit download <name>` — local skills take priority over same-named registry skills; prints `Using local version of "<name>" from skills.local/<name>`; `skill.json` is **never** copied to the agent install path
- `skillkit show <name>` — shows local metadata first (`[local]` label + `Location:` line), then registry versions if present
- `skillkit installed` — shows `[local]` badge + `localPath` column for local-source entries; `[missing]` if source directory was removed
- `skillkit add local:<name>` — validates `skills.local/<name>/` before writing to `.skillkit.yaml`; idempotent
- `skillkit sync` — `local:` entries install from disk (no network); `version` key alongside `local:` is a validation error; partial failures are isolated

**Symlinks:** Directories and files that are symlinks inside `skills.local/` are **skipped** with a warning to stderr — only real directories and real files are processed.

**Environment variables:** No new env vars are required for local skill support. The standard `SKILLKIT_REGISTRY` and `SKILLKIT_TOKEN` variables remain relevant only for registry operations.

### View Installed Skills

```bash
skillkit installed                    # default (copilot) agent path
skillkit installed --agent claude
skillkit installed --output ./path
```

### Enable Shell Completion

Enable tab-completion for all `skillkit` commands and options:

```bash
# Bash — system-wide
skillkit completion bash > /etc/bash_completion.d/skillkit
# or inline (add to ~/.bashrc):
source <(skillkit completion bash)

# Zsh
skillkit completion zsh > "${fpath[1]}/_skillkit"

# Fish
skillkit completion fish > ~/.config/fish/completions/skillkit.fish
```

## Skill Manifest (`skill.json`)

```jsonc
{
  "name": "<author>/<skill-name>",   // required, matches ^[a-z0-9_-]+/[a-z0-9_-]+$
  "version": "1.0.0",                // semver
  "description": "...",
  "author": "<author>",
  "tags": ["tag1"],
  "license": "MIT",
  "files": ["SKILL.md", "references/"], // optional: explicit include list
  "readme": "README.md",                 // optional: human-readable README shown by `skillkit show`
  "draft": true                          // optional: prompts confirmation on upload
}
```

## Skill Project Structure

```
my-skill/
├── skill.json        ← manifest (required)
├── SKILL.md          ← AI instructions (required)
├── LICENSE.txt       ← optional but recommended
└── references/       ← optional reference docs loaded on demand
```

## References

- **Configuration & auth setup**: See [references/configuration.md](references/configuration.md)
- **Sync YAML format**: See [references/sync-yaml.md](references/sync-yaml.md)
- **Full CLI command reference**: See [references/cli-commands.md](references/cli-commands.md)
