# `.skillkit.yaml` — Sync Configuration Format

The `.skillkit.yaml` file enables batch installation of skills with a single `skillkit sync` command.

## Structure

```yaml
agent: copilot  # default agent: copilot | claude | roo

skills:
  # Simple pinned reference
  - anthropics/mcp-builder@1.0.0

  # Latest version (resolved at sync time)
  - zlink-cloudtech/readme-creator

  # Per-skill agent override
  - ref: anthropics/skill-creator
    agent: claude

  # Per-skill custom output path
  - ref: zlink-cloudtech/china-mirror-config
    output: ./.claude/custom-skills/
```

## Fields

| Field | Level | Description |
|-------|-------|-------------|
| `agent` | top-level | Default agent for all skills (`copilot`, `claude`, `roo`) |
| `skills` | top-level | List of skill refs to install |
| `ref` | per-skill | Full skill ref `<author>/<name>[@version]` |
| `agent` | per-skill | Override the top-level agent for this skill |
| `output` | per-skill | Override install path for this skill |

## Behavior

- Skills are installed in dependency order
- Already-installed skills are skipped unless `--force` is passed
- Partial failures are reported; remaining skills continue to install
- Version `@latest` (or no version) resolves to the newest available version at sync time

## Generate Template

```bash
skillkit sync init
```

Creates a `.skillkit.yaml` template with comments in the current directory.

## Example: Minimal Config

```yaml
agent: copilot

skills:
  - anthropics/mcp-builder@1.2.0
  - zlink-cloudtech/readme-creator@1.0.0
```

## Example: Mixed Agents

```yaml
agent: copilot  # default

skills:
  - zlink-cloudtech/readme-creator        # installed to copilot path
  - ref: anthropics/skill-creator
    agent: claude                          # installed to claude path
  - ref: zlink-cloudtech/skillkit-guide
    output: ./.github/skills/skillkit/    # custom output path
```
