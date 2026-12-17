# Quickstart — Agent Skills Platform

**Last Updated**: 2026-12-07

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
3. You are prompted to choose a target agent type (Copilot, Claude, Roo, or Hermes). Skills already installed for the chosen agent are marked with an `[installed]` badge in the list.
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
# → .github/skills/mcp-builder/
skillkit download anthropics/mcp-builder

# Install for Claude
# → .claude/skills/mcp-builder/
skillkit download anthropics/mcp-builder --agent claude

# Install for Roo
# → .roo/skills/mcp-builder/
skillkit download anthropics/mcp-builder --agent roo

# Install for Hermes (namespaced: <author>/<name>)
# → .hermes/skills/anthropics/mcp-builder/
skillkit download anthropics/mcp-builder --agent hermes

# Install for DSH (DeepSeek Harness)
# → .agents/skills/mcp-builder/
skillkit download anthropics/mcp-builder --agent dsh

# ...globally for DSH (defaults to ~/.dsh/skills/ when DSH_HOME is unset)
# → $DSH_HOME/skills/mcp-builder/
skillkit download anthropics/mcp-builder --agent dsh --global

# Install a specific version
skillkit download anthropics/mcp-builder@1.2.0

# Custom output path (overrides --agent)
skillkit download anthropics/mcp-builder --output ./my-skills/

# Force re-download (overwrites existing installation)
skillkit download anthropics/mcp-builder --force
```

### Update Installed Skills

```bash
# Scan every known install location and choose which skills to update.
# All available updates are pre-selected — press Enter to apply them all.
skillkit update

# Update everything without prompting
skillkit update --yes

# Only list what is outdated
skillkit update --check
```

`skillkit update` checks every `.skillkit-meta.json` the CLI knows about (all agents, both
project-local and `--global`) and offers the skills whose published version is newer. Skills
installed from `skills.local/` are never updated this way. Without a TTY, or with
`--output-format json`, the command requires `--yes` or `--check` instead of prompting.

---

### Scripting with JSON Output

Every command accepts `--output-format json`. stdout then contains exactly one JSON document and
progress lines and warnings move to stderr, so the output can be piped straight into `jq`:

```bash
skillkit list --output-format json | jq -r '.data.skills[].name'
skillkit download anthropics/mcp-builder --agent claude --output-format json
```

Success documents look like `{ "success": true, "command": "download", "data": { ... } }`;
failures keep a non-zero exit code and look like
`{ "success": false, "command": "download", "error": { "message": "...", "code": "not_found" } }`.

JSON mode never prompts. `download` defaults to the `copilot` agent and project-local scope when
no flag is passed, and commands that would ask for confirmation (`init` over an existing
`SKILL.md`, `publish` of a `draft: true` skill) fail with an actionable error instead. See the
`skillkit-guide` skill for the full per-command schema.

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
  # - local:my-tool    # install from skills.local/my-tool/ (project-local skill)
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
# Create the skill directory
mkdir -p skills.local/my-tool

# SKILL.md is the only manifest — there is no separate manifest file
cat > skills.local/my-tool/SKILL.md << 'EOF'
---
name: "my-tool"
description: "A project-local skill"
license: "MIT"
metadata:
  organization: "my-org"
  author: "my-org"
  version: "0.1.0"
  homepage: "https://example.com/my-tool"
  tags: ["local", "utility"]
---

# My Tool
...instructions for the agent...
EOF
```

The directory name (`my-tool`) is the ref used by `skillkit download`, `show`, and `add`. The
frontmatter parser still requires `description`, `license`, `metadata.author`, and
`metadata.version`; `metadata.homepage` is only mandatory when publishing.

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
- A valid publish token — contact the registry operator (or pass `--no-auth` when publishing to a
  local development registry)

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

# Zsh — install into a directory on $fpath
skillkit completion zsh > "${fpath[1]}/_skillkit"
```

### Scaffold a new skill

```bash
skillkit init ./my-skill/
```

Generates:
```
my-skill/
└── SKILL.md   ← manifest + instructions with placeholder fields (version: "0.1.0", draft: true)
```

`skillkit init` creates only `SKILL.md`. It does **not** create or overwrite any other file, so any existing content is preserved. If `SKILL.md` already exists, the CLI prompts for confirmation before overwriting; pass `--force` to skip the prompt.

The scaffolded frontmatter is the canonical nested layout — edit it in place and set
`metadata.draft: false` when ready to publish:

```markdown
---
name: "<skill-name>"
description: "TODO: describe what this skill does"
license: "MIT"
metadata:
  organization: "<organization>"
  author: "<author>"
  version: "0.1.0"
  homepage: "https://example.com"
  tags: []
  draft: true
---

# Skill Name

TODO: describe what this skill does and how to use it.
```

Required metadata:

| Field | Required | Notes |
|-------|----------|-------|
| `name` | Yes | Top level; plain slug matching `^[a-z0-9_-]+$` (no `author/` prefix) |
| `description` | Yes | Top level |
| `license` | Yes | Top level; e.g. `MIT` |
| `metadata.author` | Yes | Maintainer namespace |
| `metadata.version` | Yes | Semver, e.g. `0.1.0` |
| `metadata.homepage` | Yes (to publish) | Absolute `http(s)` URL; replace the scaffolded placeholder |
| `metadata.organization` | No | Optional owner namespace used for published refs; must match `^[a-z0-9_-]+$` |
| `metadata.tags` | No | Array of strings |
| `metadata.files` | No | Explicit file inclusion list for packaging |
| `metadata.draft` | No | Boolean, `true` in new scaffolds |

> [!NOTE]
> `metadata.draft` defaults to `true` in newly scaffolded skills. Draft skills **cannot be published** without confirmation — see the Publish section below.

### Publish

```bash
# Build a .skill package without publishing
skillkit pack ./my-skill/

# Publish a skill directory (packaged automatically)
skillkit publish ./my-skill/

# Publish an existing package directly
skillkit publish ./your-org-your-skill-0.1.0.skill
skillkit publish ./your-org-your-skill-0.1.0.tgz

# Publish to an unauthenticated local registry (development only)
skillkit publish ./my-skill/ --no-auth
```

`publish` accepts a skill directory or a `.skill`/`.tgz` package. For a directory the CLI will:

1. Validate `SKILL.md` frontmatter and required fields
2. Print a deprecation warning when the manifest uses the legacy flat layout: `⚠ SKILL.md uses legacy flat frontmatter; move fields under metadata`
3. Reject a manifest without `metadata.homepage`, or with a value that is not an absolute `http(s)` URL
4. **Check for draft status** — if `metadata.draft: true`, prompt you to promote to a formal release:
   ```
   ⚠  This skill is marked as draft. Publish as a formal release? (y/N)
   ```
   Answering `y` rewrites `metadata.draft: false` in your local `SKILL.md` and proceeds. Answering `n` aborts with no changes and exit code `0`.
5. Package the directory into a `.skill` archive (respecting `metadata.files` if present)
6. Publish to the registry with a SHA256 integrity hash
7. Print the published `name`, `version`, and `sha256`

New and updated skills must use the nested `metadata` form; the legacy flat layout is still
readable so previously published versions keep installing, but it is deprecated for new work.

### Verify

```bash
skillkit show your-org/your-skill
```

### Delete a published version

```bash
skillkit unpublish your-org/your-skill@1.0.0 --force
```

The ref must include `@version`, and `--force` is required to confirm the deletion. Unpublish
uses the same token as publishing.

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

# Start the registry server (dev mode with tsx watch)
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
| `Error: no token configured. Run 'skillkit config set-token <token>' first.` | No publish token | Run `skillkit config set-token <token>` |
| `Error: SKILL.md is missing required field: homepage` / `Error: HTTP 400: SKILL.md is missing required field: homepage` | `metadata.homepage` absent | Add an absolute `http(s)` URL under `metadata` |
| `Error: SKILL.md homepage "<value>" must be a valid http(s) URL` | Homepage is not absolute or not http(s) | Fix `metadata.homepage` |
| `Error: HTTP 409: Version already exists` | Duplicate publish attempt | Bump `metadata.version` in `SKILL.md` |
| `Error: Checksum mismatch` | Corrupt download | Re-run the download command |
| `Aborted — set draft: false in SKILL.md before publishing.` | Skill has `metadata.draft: true` and user declined the prompt (exits `0`) | Set `metadata.draft: false`, or answer `y` when prompted |
| `⚠ SKILL.md uses legacy flat frontmatter; move fields under metadata` | Metadata fields sit at the top level (warning only) | Move them under `metadata` |
| `Run with --force to confirm unpublish.` | `unpublish` called without `--force` | Re-run with `--force` |
| `Error: .skillkit.yaml not found` | Missing project config | Run `skillkit sync init` |
| `Error: SKILL.md name "<value>" must match ^[a-z0-9_-]+$` | Invalid `SKILL.md` name format | Fix the top-level `name` field |
| `Error: Registry unavailable at <url>` | Backend not reachable | Check server is running and URL is correct |
| `Error: File too large` | Package exceeds 10 MB | Trim skill files; check `metadata.files` in `SKILL.md` |
