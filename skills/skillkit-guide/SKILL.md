---
name: skillkit-guide
description: Guide for AI agents to fluently use the skillkit CLI tool. Use when users want to (1) install or configure skillkit, (2) discover, download, or manage skills from the registry, (3) create and publish a new skill, (4) batch-install skills via .skillkit.yaml sync, or (5) understand the skill manifest format and project structure. This skill covers the complete skillkit workflow end-to-end.
license: Complete terms in LICENSE.txt
metadata:
  organization: zlink-cloudtech
  author: zlink-cloudtech
  version: 1.10.0
  homepage: https://github.com/zlink-cloudtech/agent-skills
  tags:
    - skillkit
    - cli
    - skills
    - registry
    - workflow
    - agent
---

# Skillkit Guide

`skillkit` is a CLI for discovering, downloading, creating, and publishing agent skills to a central registry. Skills are modular knowledge packages that extend AI agent capabilities.

## Quick Setup

```bash
# Install globally from the public npm registry (no auth required)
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
- `DSH_HOME` — DSH configuration root; `--agent dsh --global` installs to `$DSH_HOME/skills` (default `~/.dsh/skills`)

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
| `dsh` | `.agents/skills/<name>/` |

Add `--global` to install under the home directory instead (`~/.copilot/skills`,
`~/.claude/skills`, `~/.roo/skills`, `$DSH_HOME/skills`), for example
`skillkit download anthropics/mcp-builder --agent dsh --global`.

> [!NOTE]
> Use `--force` to overwrite an already-installed skill.

### Create & Publish a Skill

```bash
# Scaffold a new skill project in ./my-skill/
skillkit init my-skill

# Edit SKILL.md frontmatter and body, then build or publish
skillkit pack ./my-skill
skillkit upload ./my-skill
skillkit upload ./zlink-cloudtech-my-skill-1.0.0.skill
```

`skillkit init` creates `SKILL.md` with YAML frontmatter metadata (including `draft: true`). If `SKILL.md` already exists, the CLI prompts for confirmation before overwriting; pass `--force` to skip the prompt.

Remove `draft: true` or set `draft: false` before uploading to production.

`skillkit pack` creates a `.skill` archive. `skillkit upload` accepts either a skill directory or an existing `.skill` package; legacy `.tgz` packages remain supported for compatibility.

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
│   └── SKILL.md      ← manifest + AI instructions
└── another-skill/
  └── SKILL.md
```

**`local:` ref format:** Use `local:<dirName>` wherever a skill ref is accepted. The `<dirName>` is the **directory name** under `skills.local/` — not the `name` field in `SKILL.md` frontmatter.

**Key behaviors:**
- `skillkit list` — local skills appear first with a `[local]` badge; draft local skills (`draft: true` in frontmatter) show `[draft]` annotation; registry unreachable → shows local skills + stderr warning (exit 0)
- `skillkit download <name>` — local skills take priority over same-named registry skills; prints `Using local version of "<name>" from skills.local/<name>`; legacy manifest files are never copied to the agent install path
- `skillkit show <name>` — shows local metadata first (`[local]` label + `Location:` line), then registry versions if present
- `skillkit installed` — shows `[local]` badge + `localPath` column for local-source entries; `[missing]` if source directory was removed
- `skillkit add local:<name>` — validates `skills.local/<name>/` before writing to `.skillkit.yaml`; idempotent
- `skillkit sync` — `local:` entries install from disk (no network); `version` key alongside `local:` is a validation error; partial failures are isolated

**Symlinks:** Directories and files that are symlinks inside `skills.local/` are **skipped** with a warning to stderr — only real directories and real files are processed.

**Environment variables:** No new env vars are required for local skill support. The standard `SKILLKIT_REGISTRY` and `SKILLKIT_TOKEN` variables remain relevant only for registry operations.

### Update Installed Skills

```bash
# Scan every known install location, then choose which skills to update.
# Every available update is pre-selected — press Enter to update all of them.
skillkit update

# Update everything without prompting (CI, scripts)
skillkit update --yes

# Only report what is available, install nothing
skillkit update --check
```

`skillkit update` reads every `.skillkit-meta.json` the CLI knows about (every agent, both
project-local and `--global`), compares each registry-sourced skill with the newest published
version, and offers the outdated ones. Skills installed from `skills.local/` are never updated
this way. Scope the scan with `--agent`, `--output` or `--global`.

Without a TTY, or with `--output-format json`, the command does not guess: it fails with an
actionable error and asks for `--yes` (apply all) or `--check` (list only).

### View Installed Skills

```bash
skillkit installed                    # default (copilot) agent path
skillkit installed --agent claude
skillkit installed --output ./path
```

### Scripting with JSON Output

Add `--output-format json` to any command when the output is consumed by a script. stdout carries
a single JSON document (`{ "success": true, "command": ..., "data": ... }`), while progress lines
and warnings go to stderr. Failures keep the non-zero exit code and use
`{ "success": false, "error": { "message": ..., "code": ... } }`.

```bash
skillkit list --output-format json | jq -r '.data.skills[].name'
skillkit download anthropics/mcp-builder --agent claude --output-format json
```

JSON mode never prompts: `download` defaults to the `copilot` agent and project-local scope, and
commands that would ask for confirmation (`init` over an existing `SKILL.md`, `publish` of a draft
skill) fail with an actionable error instead. See references/cli-commands.md for the full envelope
and per-command `data` fields.

### Enable Shell Completion

Enable tab-completion for all `skillkit` commands and options:

```bash
# Bash — system-wide
skillkit completion bash > /etc/bash_completion.d/skillkit
# or inline (add to ~/.bashrc):
source <(skillkit completion bash)

# Zsh — install into a directory on $fpath
skillkit completion zsh > "${fpath[1]}/_skillkit"
```

## Skill Manifest (`SKILL.md` frontmatter)

```yaml
---
name: <skill-name>
description: ...
license: MIT
metadata:
  organization: <organization>
  author: <author>
  version: "1.0.0"
  homepage: https://github.com/<organization>/<skill-name>
  tags:
    - tag1
  files:
    - SKILL.md
    - references/
  draft: true
---

# Skill content
```

Only `name`, `description`, and `license` are top-level fields; everything else is grouped under
`metadata`. `metadata.homepage` is required: publish fails when it is missing or is not an absolute
`http(s)` URL. Legacy flat manifests are still readable, but new skills should use this nested form.

## Skill Project Structure

```
my-skill/
├── SKILL.md          ← manifest + AI instructions (required)
├── LICENSE.txt       ← optional but recommended
└── references/       ← optional reference docs loaded on demand
```

## References

- **Configuration & auth setup**: See [references/configuration.md](references/configuration.md)
- **Sync YAML format**: See [references/sync-yaml.md](references/sync-yaml.md)
- **Full CLI command reference**: See [references/cli-commands.md](references/cli-commands.md)
