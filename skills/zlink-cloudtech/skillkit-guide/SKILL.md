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

`skillkit init` creates `skill.json` with `"draft": true`. Remove or set `"draft": false` before uploading to production.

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

### View Installed Skills

```bash
skillkit installed                    # default (copilot) agent path
skillkit installed --agent claude
skillkit installed --output ./path
```

### Upgrade skillkit

```bash
skillkit update
```

This fetches the latest version and installs it via npm. To check which version is currently installed:

```bash
skillkit --version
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
