# ADR-006: `.skillkit.yaml` Format for Batch Install

**Status**: Accepted  
**Date**: 2026-03-22  
**Deciders**: zlink-cloudtech team

---

## Context

Teams need a way to declare the complete set of skills required by a project so they can be installed with a single command (`skillkit sync`). This config file should be committable to source control and human-editable.

## Decision

Use a YAML file named `.skillkit.yaml` in the project root with the following structure:

```yaml
agent: copilot          # top-level default agent (optional, default: "copilot")
skills:
  - anthropics/mcp-builder@1.0.0      # plain string ref
  - ref: zlink/readme-creator          # object form with per-skill override
    agent: claude
```

Parse with the `js-yaml` package (MIT, actively maintained). The top-level `agent` field sets the default install target; per-entry `agent` overrides the default. Each entry is normalized to `{ ref: string; agent: AgentName }` after parsing.

## Rationale

- **YAML over JSON**: YAML supports inline comments, which is important for a config file that developers commit and edit. Comments allow teams to document why a skill is included or what version they're pinned to.
- **Top-level `agent` + per-entry override**: Matches the CLI flag model for `download`, keeping the abstraction thin. Most teams install all skills for one agent; overrides handle exceptions.
- **Plain string shorthand**: `- author/name[@version]` is ergonomic for the common case. Object form is available when per-skill customisation is needed.
- **`js-yaml`**: MIT-licensed, well-maintained, widely used in Node.js tooling.

## Alternatives Considered

- **JSON**: No inline comment support. Rejected for a committable developer-facing config file.
- **TOML**: Less familiar to the target audience (Node.js/web developers). Adds a less common dependency.
- **Custom DSL**: Unnecessary complexity with no benefit over YAML.

## Consequences

- **Positive**: Human-readable, comment-supporting config suitable for source control.
- **Positive**: Format maps directly to CLI options — thin abstraction layer.
- **Positive**: `js-yaml` is well-maintained and MIT-licensed.
- **Negative**: YAML indentation sensitivity can cause subtle parse errors (mitigated by error messages with line numbers from `js-yaml`).
- **Negative**: Another project-level dotfile to explain to new team members.
