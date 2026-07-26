# Push Skills Tool

Automated script for discovering and publishing all skills from the `skills/` directory to the configured registry.

## Overview

The `push-skills` tool streamlines the workflow of publishing multiple skills to the Agent Skills Registry by:

1. **Auto-discovering** skills in the `skills/<author>/<skill-name>/` directory structure
2. **Validating** skill manifest format (`skill.json`)
3. **Building** the CLI if needed
4. **Uploading** skills to the registry (sequentially or in parallel)
5. **Reporting** detailed success/failure information

## Quick Start

### Prerequisites

- Node.js ≥20.0.0
- pnpm ≥9.0.0
- Registry token configured (see Configuration section)

### Basic Usage

```bash
# Preview what will be pushed (dry-run)
npm run push-skills:dry-run

# Push all discovered skills to registry
npm run push-skills

# Push with 4 parallel connections
npm run push-skills -- --parallel=4

# Using shell script directly
./scripts/push-skills.sh --dry-run
./scripts/push-skills.sh --parallel=4
```

## Commands

### `npm run push-skills`

Pushes all discovered skills sequentially to the registry.

```bash
npm run push-skills
```

**Output:**
```
🚀 Skill Registry Push Tool

Discovering skills...
Found 3 skill(s):
  - anthropics/mcp-builder@1.0.0
  - anthropics/skill-creator@1.0.0
  - zlink-cloudtech/readme-creator@1.0.0

Pushing with concurrency=1...
→ Pushing anthropics/mcp-builder@1.0.0... ✓ Published anthropics/mcp-builder@1.0.0 (sha256: abc123...)
→ Pushing anthropics/skill-creator@1.0.0... ✓ Published anthropics/skill-creator@1.0.0 (sha256: def456...)
→ Pushing zlink-cloudtech/readme-creator@1.0.0... ✓ Published zlink-cloudtech/readme-creator@1.0.0 (sha256: ghi789...)

Summary: 3 pushed, 0 failed
```

### `npm run push-skills:dry-run`

Preview mode - shows which skills will be pushed without actually publishing.

```bash
npm run push-skills:dry-run
```

### Options

#### `--dry-run`

Preview mode. Discovers skills and shows what would be pushed, but doesn't execute publishes.

```bash
npm run push-skills -- --dry-run
./scripts/push-skills.sh --dry-run
```

#### `--parallel=N`

Parallel publish with `N` concurrent connections. Default is `1` (sequential).

```bash
# Push 4 skills simultaneously
npm run push-skills -- --parallel=4

# Combine with dry-run
npm run push-skills -- --dry-run --parallel=2
```

## Configuration

### Priority Order

Configuration is resolved in this order (first match wins):

1. **Environment Variables** (highest priority)
   - `SKILLKIT_TOKEN` - Registry authentication token
   - `SKILLKIT_REGISTRY` - Registry URL (defaults to `https://registry.skills.zlink.dev`)

2. **Configuration File** - `~/.skillkitrc.json`
   ```json
   {
     "token": "ghp_...",
     "registry": "https://your-registry.com"
   }
   ```

3. **Default Values** (lowest priority)
   - Registry: `https://registry.skills.zlink.dev`
   - Token: Required (script will error if missing)

### Setting Up Token

```bash
# Option 1: Using CLI (interactive)
npm run skillkit -- config set-token <your-token>

# Option 2: Environment variable (session)
export SKILLKIT_TOKEN=<your-token>
npm run push-skills

# Option 3: Edit ~/.skillkitrc.json directly (file is created with mode 600)
{
  "token": "your-token-here",
  "registry": "https://registry.skills.zlink.dev"
}
```

## Skill Directory Structure

The tool expects the following structure:

```
skills/
├── <author>/
│   └── <skill-name>/
│       ├── skill.json          # Required: skill manifest
│       ├── SKILL.md            # Recommended: skill documentation
│       ├── LICENSE.txt         # Recommended: license file
│       └── ...                 # Other skill files
└── ...
```

### `skill.json` Format

Each skill must have a valid `skill.json` manifest in its root directory:

```json
{
  "name": "author/skill-name",
  "version": "1.0.0",
  "description": "What this skill does",
  "author": "author-name",
  "tags": ["tag1", "tag2"],
  "license": "MIT"
}
```

**Required fields:**
- `name` - Format: `author/skill-name` (lowercase, alphanumeric, hyphens, underscores)
- `version` - Semantic version (X.Y.Z)
- `description` - Skill purpose/functionality
- `author` - Author name
- `license` - License identifier

## How It Works

### Discovery Phase

```
Scan skills/ directory
  ↓
Find skill.json files in skills/<author>/<skill-name>/
  ↓
Parse and validate manifests
  ↓
Report discovered skills
```

### Build Phase

```
Check if CLI is compiled (cli/dist/)
  ↓
If not found, auto-build with: pnpm --filter=@zlink-cloudtech/skillkit build
```

### Publish Phase

```
For each skill:
  Execute: skillkit publish <skill-path>
  Handle success/failure
  Track statistics
```

### Report Phase

```
Summarize results:
  - Total pushed
  - Failed skills
  - Error details (if any)
```

## Use Cases

### Scenario 1: First-Time Push

```bash
# Step 1: Verify configuration
npm run push-skills:dry-run

# Step 2: Review discovered skills
# Output should list all 3 skills

# Step 3: Push to registry
npm run push-skills
```

### Scenario 2: Quick Multi-Skill Push

For faster publishing with multiple skills:

```bash
npm run push-skills -- --parallel=4
```

### Scenario 3: Adding a New Skill

```bash
# 1. Create skill directory
mkdir -p skills/my-org/my-skill

# 2. Create skill.json
cat > skills/my-org/my-skill/skill.json << 'EOF'
{
  "name": "my-org/my-skill",
  "version": "1.0.0",
  "description": "My new skill",
  "author": "my-org",
  "license": "MIT"
}
EOF

# 3. Add skill files (SKILL.md, source code, etc.)

# 4. Verify it's discoverable
npm run push-skills:dry-run

# 5. Push when ready
npm run push-skills
```

### Scenario 4: CI/CD Integration

```bash
#!/bin/bash
set -e

# Set token from environment
export SKILLKIT_TOKEN=${{ secrets.REGISTRY_TOKEN }}
export SKILLKIT_REGISTRY=${{ secrets.REGISTRY_URL }}

# Push skills with 2 parallel connections
npm run push-skills -- --parallel=2

echo "✓ All skills published successfully"
```

## Troubleshooting

### "No skills found to push"

**Possible causes:**
- Missing `skill.json` in skill directories
- Invalid `skill.json` format (not valid JSON)
- Incorrect directory structure

**Solution:**
```bash
# Check directory structure
ls -la skills/author/
ls -la skills/author/skill-name/

# Run dry-run to see warnings
npm run push-skills:dry-run
```

### "no token configured"

**Cause:** Registry token not configured.

**Solutions:**

```bash
# Option 1: Use CLI to configure
npm run skillkit -- config set-token <your-token>

# Option 2: Set environment variable
export SKILLKIT_TOKEN=<your-token>
npm run push-skills

# Option 3: Edit config file
# ~/.skillkitrc.json (must have mode 600)
```

### "Push failed with validation error"

**Possible issues:**
- `name` field doesn't match `author/name` format
- `version` is not valid semantic version
- Required fields missing

**Solution:**
```bash
# Validate skill.json format
cat skills/author/skill-name/skill.json | jq .

# Verify required fields are present
jq '.name, .version, .description, .author, .license' \
  skills/author/skill-name/skill.json
```

### Network/Registry Connection Issues

**Possible causes:**
- Registry URL is incorrect
- Network connectivity problems
- Registry service is down

**Solutions:**
```bash
# Verify registry is accessible
curl -v https://registry.skills.zlink.dev/skills

# Check configuration
cat ~/.skillkitrc.json

# Test with verbose output (for debugging)
npm run push-skills -- --dry-run
```

## Advanced Usage

### Combining Options

```bash
# Dry-run with parallel settings visualization
npm run push-skills -- --dry-run --parallel=4

# Shell script with both options
./scripts/push-skills.sh --dry-run --parallel=2
```

### Shell Script

The shell wrapper (`scripts/push-skills.sh`) provides convenient access:

```bash
# Equivalent to npm run push-skills
./scripts/push-skills.sh

# With options
./scripts/push-skills.sh --parallel=4
./scripts/push-skills.sh --dry-run
./scripts/push-skills.sh --dry-run --parallel=2
```

## Files

| File | Purpose |
|------|---------|
| `scripts/push-skills.js` | Main script (Node.js ESM) |
| `scripts/push-skills.sh` | Shell wrapper for easy invocation |
| `scripts/README.md` | Quick reference guide |
| `scripts/PUSH_SKILLS.md` | Comprehensive documentation |

## Related Commands

```bash
# Single skill publish
npm run skillkit -- publish skills/author/skill-name

# List published skills
npm run skillkit -- list

# Download a skill
npm run skillkit -- download author/skill-name@version

# Show skill details
npm run skillkit -- show author/skill-name@version

# Configure registry settings
npm run skillkit -- config set-token <token>
```

## See Also

- [Push Skills Summary](../../PUSH_SKILLS_SUMMARY.md) — Quick reference
- [Skillkit CLI Documentation](../../cli/) — CLI tool reference
- [Registry Backend Documentation](../../backend/) — Server API reference

---

**Version**: 1.0.0  
**Last Updated**: 2026-03-22  
**Created by**: GitHub Copilot CLI
