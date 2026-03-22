# Scripts Tools Documentation

This directory contains documentation for automation and utility scripts in the Agent Skills Platform.

## Available Tools

### [Push Skills (`push-skills.js`)](./push-skills.md)

Automated tool for discovering and publishing skills to the registry.

- **Purpose**: Auto-discover `skills/` directory structure and push skills to configured Registry
- **Usage**: `npm run push-skills` or `./scripts/push-skills.sh`
- **Features**: 
  - Automatic skill discovery from `skills/<author>/<skill-name>/` directories
  - Sequential or parallel uploads (`--parallel=N`)
  - Dry-run mode (`--dry-run`) for preview
  - Color-coded output and detailed reporting

**Quick Start:**
```bash
# Preview what will be pushed
npm run push-skills:dry-run

# Push all discovered skills
npm run push-skills

# Parallel push (4 concurrent uploads)
npm run push-skills -- --parallel=4
```

---

## Directory Structure

```
docs/scripts/
├── README.md                    # This file - Tools index
├── push-skills.md              # Push Skills tool documentation
└── (additional tools as needed)
```

## Integration

All script tools are documented in detail in their individual `.md` files within this directory.

Main README references are kept brief with links to these detailed documents to maintain clarity and organization.

See [../../README.md](../../README.md#scripts-tools) for main project documentation links.
