# Quickstart — Agent Skills Platform

**Last Updated**: 2026-03-28

---

## For Skill Consumers

### Install the CLI

```bash
npm install -g @zlink-cloudtech/skillkit
# or:
pnpm add -g @zlink-cloudtech/skillkit
```

Requires Node.js ≥ 20.0.0.

### Browse Available Skills

```bash
# List all published skills
skillkit list

# Filter by keyword (matches name and tags)
skillkit list --search mcp

# View all versions for a skill
skillkit show anthropics/mcp-builder

# View a specific version with SKILL.md preview (first 50 lines)
skillkit show anthropics/mcp-builder@1.0.0
```

### Interactive Download

Run `skillkit download` with no arguments to enter the interactive skill browser:

```bash
skillkit download
```

**Step-by-step flow:**

1. The CLI fetches the skill catalog from the registry. If the registry is unreachable, it exits immediately with an error and the configured registry URL — no TUI is shown.
2. An ASCII-rendered header displaying the product logo, name, and version appears.
3. You are prompted to choose a target agent type (Copilot, Claude, or Roo). Skills already installed for the chosen agent are marked with an `[installed]` badge in the list.
4. You are prompted to choose the installation scope: **Project-local** (under the current working directory) or **Global** (in your home directory).
5. A scrollable, multi-select list of available skills is displayed showing each skill's name, version, and author.
6. A review step shows the description for each skill you selected (with a friendly fallback when no description is published).
7. A final confirmation prompt summarizes the chosen agent, install scope, and selected skills. Already-installed skills are flagged with a warning. Confirm to install, or cancel to exit cleanly with no changes.
8. Installation outcomes are reported per skill: `✓ Installed` or `✗ Failed`.

**Keyboard shortcuts:**

| Key | Action |
|-----|--------|
| `↑` / `↓` | Navigate the skill list |
| `Space` | Toggle selection |
| `Enter` | Confirm current step |
| `Ctrl+C` | Abort at any step (exits cleanly, nothing installed) |

**Optional flags:**

```bash
# Pre-select agent type (skips agent prompt)
skillkit download --agent claude

# Pre-select install scope as global (skips scope prompt)
skillkit download --global

# Pre-select both agent and scope (skips both prompts)
skillkit download --agent copilot --global

# Pre-select agent and force reinstall of already-installed skills
skillkit download --agent copilot --force

# Override install path (overrides --agent and --global)
skillkit download --output ./my-skills/
```

### Download and Install a Skill (Non-Interactive)

```bash
# Install latest version for GitHub Copilot (default)
# → .github/skills/anthropics/mcp-builder/
skillkit download anthropics/mcp-builder

# Install for Claude
# → .claude/skills/anthropics/mcp-builder/
skillkit download anthropics/mcp-builder --agent claude

# Install for Roo
# → .roo/skills/anthropics/mcp-builder/
skillkit download anthropics/mcp-builder --agent roo

# Install a specific version
skillkit download anthropics/mcp-builder@1.2.0

# Custom output path (overrides --agent)
skillkit download anthropics/mcp-builder --output ./my-skills/

# Force re-download (overwrites existing installation)
skillkit download anthropics/mcp-builder --force
```

---

## For Teams (Batch Install)

### Create a project skill config

```bash
skillkit sync init
```

This creates `.skillkit.yaml` in the current directory:

```yaml
# Agent to install skills for. Options: copilot, claude, roo
agent: copilot

skills:
  # Add skill refs below. Format: <author>/<name>[@version]
  # - anthropics/mcp-builder@1.0.0
  # - ref: anthropics/skill-creator
  #   agent: claude    # per-skill agent override
  # - local:my-tool   # project-local skill (no registry, no version key)
```

### Edit and sync

```bash
# Add a skill dependency to .skillkit.yaml (creates the file if it doesn't exist)
skillkit add anthropics/mcp-builder@1.0.0

# Add with a per-skill agent override
skillkit add anthropics/skill-creator --agent claude

# If the same author/name already exists, the entry is updated in place
skillkit add anthropics/mcp-builder@2.0.0

# Install all skills declared in .skillkit.yaml
skillkit sync

# Use a custom config file
skillkit sync --config ./team-skills.yaml

# Force re-download all skills (even if already installed)
skillkit sync --force
```

`sync` is **idempotent**: skills already installed at the pinned version are silently skipped.

---

## Working with Local Skills

Projects can include a `skills.local/` directory for skills that are not published to the registry — useful for organization-private instructions, work-in-progress skills, or project-specific agent customizations.

### Create a local skill

```bash
# Create the directory structure
mkdir -p skills.local/my-tool

# Create a minimal skill.json manifest
cat > skills.local/my-tool/skill.json << 'EOF'
{
  "name": "my-org/my-tool",
  "version": "0.1.0",
  "description": "A project-local skill",
  "author": "my-org",
  "tags": ["local", "utility"],
  "license": "MIT"
}
EOF

# Add the main skill instructions file
cat > skills.local/my-tool/SKILL.md << 'EOF'
# My Tool
...instructions for the agent...
EOF
```

### Discover and install local skills

```bash
# List all skills — local skills appear first with [local] badge
skillkit list
skillkit list --search utility   # search includes local skills

# Show detailed metadata for a local skill
skillkit show my-tool

# Install to default Copilot path (.github/skills/my-tool/)
skillkit download my-tool

# Install to a specific agent's path
skillkit download my-tool --agent claude
skillkit download my-tool --force   # force reinstall
```

When a local skill and a registry skill share the same name, **the local skill takes priority** and the CLI prints: `Using local version of "my-tool" from skills.local/my-tool`.

### Add local skills to batch sync

```bash
# Add a local skill to .skillkit.yaml (validates skills.local/my-tool/ exists)
skillkit add local:my-tool

# Install all skills including local entries
skillkit sync
```

In `.skillkit.yaml`, local skills use the `local:` prefix. The `version` key must not be used with `local:` entries:

```yaml
agent: copilot

skills:
  # Registry skill
  - anthropics/mcp-builder@1.0.0

  # Local skill (no network required)
  - local:my-tool

  # Local skill with per-skill agent override
  - ref: local:my-tool
    agent: claude
```

### View installed skills (including local sources)

```bash
skillkit installed
```

Local-source entries show a `[local]` badge and the path to the source directory. If the source directory has been removed since install, a `[missing]` annotation is shown.

---

## For Skill Authors

### Prerequisites

- A running registry (or access to the default registry)
- A valid publish token — contact the registry operator

### Configure authentication

```bash
# Save token to ~/.skillkitrc.json (mode 600)
skillkit config set-token <your-token>

# Point to a private registry (optional)
skillkit config set-registry https://your-registry.example.com
```

### Enable shell completion

```bash
# Bash — system-wide (requires bash-completion package)
skillkit completion bash > /etc/bash_completion.d/skillkit

# Bash — current session / add to ~/.bashrc
source <(skillkit completion bash)

# Zsh — write to your fpath
skillkit completion zsh > "${fpath[1]}/_skillkit"

# Fish
skillkit completion fish > ~/.config/fish/completions/skillkit.fish
```

### Scaffold a new skill

```bash
skillkit init ./my-skill/
```

Generates:
```
my-skill/
└── skill.json   ← manifest with placeholder fields (version: "0.1.0", draft: true)
```

`skillkit init` creates only `skill.json`. It does **not** create or overwrite `SKILL.md`, so any existing content is preserved. If `skill.json` already exists, the CLI prompts for confirmation before overwriting; pass `--force` to skip the prompt.

Edit `skill.json` — fill in all fields and set `draft: false` when ready to publish:
```json
{
  "name": "your-org/your-skill",
  "version": "0.1.0",
  "description": "What this skill does",
  "author": "your-org",
  "tags": ["your", "tags"],
  "license": "MIT",
  "draft": false
}
```

`name` must match `^[a-z0-9_-]+/[a-z0-9_-]+$`.

> [!NOTE]
> The `draft` field defaults to `true` in newly scaffolded skills. Draft skills **cannot be published** without confirmation — see the Publish section below.

### Publish

```bash
skillkit pack ./my-skill/
skillkit publish ./my-skill/
# or publish an existing package directly
skillkit publish ./your-org-your-skill-0.1.0.skill
```

The CLI will:
1. Validate `SKILL.md` frontmatter and required fields
2. **Check for draft status** — if `draft: true`, prompt you to promote to a formal release:
   ```
   ⚠  This skill is marked as draft. Publish as a formal release? (y/N)
   ```
  Answering `y` sets `draft: false` in your local `SKILL.md` and proceeds. Answering `n` aborts with no changes.
3. Package the directory into a `.skill` archive when you publish a directory (respecting `files` list if present)
4. Publish to the registry with SHA256 integrity hash
5. Print the published `name`, `version`, and `sha256`

### Verify

```bash
skillkit show your-org/your-skill
```

---

## Run the Registry Locally

```bash
# Clone the repository
git clone https://github.com/zlink-cloudtech/agent-skills
cd agent-skills

# Install all workspace dependencies
pnpm install

# Configure environment
cp .env.example .env
# Edit .env: set REGISTRY_TOKEN=<secret>

# Start the registry server (dev mode with ts-node)
cd backend && pnpm dev
# Server listens on http://localhost:3000 by default

# Build all packages
pnpm build

# Run the full integration test suite
pnpm test

# Point your CLI at the local registry
skillkit config set-registry http://localhost:3000
```

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `Error: Authentication required` | No token configured | Run `skillkit config set-token <token>` |
| `Error: Version already exists` | Duplicate publish attempt | Bump `version` in `SKILL.md` |
| `Error: Checksum mismatch` | Corrupt download | Re-run the download command |
| `Aborted — set draft: false in SKILL.md before publishing.` | Skill has `draft: true` and user declined the prompt | Set `draft: false` in `SKILL.md`, or answer `y` when prompted |
| `Error: .skillkit.yaml not found` | Missing project config | Run `skillkit sync init` |
| `Error: SKILL.md name must match ^[a-z0-9_-]+$` | Invalid `SKILL.md` name format | Fix the `name` field |
| `Error: Registry unavailable at <url>` | Backend not reachable | Check server is running and URL is correct |
| `Error: File too large` | Package exceeds 10 MB | Trim skill files; check `files` in `SKILL.md` |
