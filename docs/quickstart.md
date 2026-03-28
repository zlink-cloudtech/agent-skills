# Quickstart — Agent Skills Platform

**Last Updated**: 2026-03-28

---

## For Skill Consumers

### Install the CLI

```bash
npm install -g @zlinkcloudtech/skillkit
# or:
pnpm add -g @zlinkcloudtech/skillkit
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

### Download and Install a Skill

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

## For Skill Authors

### Prerequisites

- A running registry (or access to the default registry)
- A valid upload token — contact the registry operator

### Configure authentication

```bash
# Save token to ~/.skillkitrc.json (mode 600)
skillkit config set-token <your-token>

# Point to a private registry (optional)
skillkit config set-registry https://your-registry.example.com
```

### Scaffold a new skill

```bash
skillkit init ./my-skill/
```

Generates:
```
my-skill/
├── skill.json   ← manifest with placeholder fields (version: "0.1.0", draft: true)
└── SKILL.md     ← skill documentation template
```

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
skillkit upload ./my-skill/
```

The CLI will:
1. Validate `skill.json` format and required fields
2. **Check for draft status** — if `"draft": true`, prompt you to promote to a formal release:
   ```
   ⚠  This skill is marked as draft. Publish as a formal release? (y/N)
   ```
   Answering `y` sets `"draft": false` in your local `skill.json` and proceeds. Answering `n` aborts with no changes.
3. Package the directory into a `.tgz` tarball (respecting `files` list if present)
4. Upload to the registry with SHA256 integrity hash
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
| `Error: Version already exists` | Duplicate upload attempt | Bump `version` in `skill.json` |
| `Error: Checksum mismatch` | Corrupt download | Re-run the download command |
| `Aborted — set draft: false in skill.json before publishing.` | Skill has `"draft": true` and user declined the prompt | Set `"draft": false` in `skill.json`, or answer `y` when prompted |
| `Error: .skillkit.yaml not found` | Missing project config | Run `skillkit sync init` |
| `Error: name must match ^[a-z0-9_-]+/[a-z0-9_-]+$` | Invalid `skill.json` name format | Fix the `name` field |
| `Error: Registry unavailable at <url>` | Backend not reachable | Check server is running and URL is correct |
| `Error: File too large` | Tarball exceeds 10 MB | Trim skill files; check `files` field in `skill.json` |
