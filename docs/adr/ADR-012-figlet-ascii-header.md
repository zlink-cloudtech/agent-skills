# ADR-012 — Use figlet for ASCII Header Rendering

**Status**: Accepted  
**Date**: 2026-03-28  
**Feature**: Interactive Skill Selection (`feat/001-interactive-skill-select`)

---

## Context

The interactive download mode specification (FR-002) requires that an ASCII-rendered startup header containing the product logo, product name, and current version be displayed when the interactive flow begins — specifically, after a successful catalog fetch and before ANY interactive prompts are shown.

Requirements for the rendering approach:
- Must produce deterministic, terminal-friendly ASCII art output
- Must accept a dynamic string input (product name read from `brand.config.yaml` at runtime — Constitution Principle VI)
- Must accept a version string (read from `cli/package.json` at runtime)
- Should not require hardcoded output that must be manually updated when the name or version changes

---

## Decision

Use the `figlet` npm package (`^1.7`) to render the product name as ASCII art. A two-line header is rendered:

```
<figlet-rendered product name>
<version line below ASCII art>
```

The product name is sourced from the active brand profile in `brand.config.yaml` (read via the brand-config reader) at runtime, satisfying Constitution Principle VI (Brand Configurability). The version is sourced from the `cli/package.json` `version` field at runtime.

The header is rendered and printed to stdout by `cli/src/lib/ascii-header.ts`, which exports a `renderHeader(name: string, version: string): string` function.

---

## Consequences

**Positive:**
- Rendering is fully dynamic — name and version are injected at render time, not hardcoded.
- `figlet` is a stable, well-maintained package with broad adoption in Node CLIs.
- ASCII art output is deterministic for a given input string and font, making it testable.
- Satisfies Constitution Principle VI: brand name changes in `brand.config.yaml` automatically flow through to the CLI header with no code changes.

**Negative / Trade-offs:**
- Adds a runtime dependency (`figlet`) and a dev dependency (`@types/figlet`) to the `cli/` package.
- Output width depends on terminal font metrics; very long product names may wrap. This is acceptable for the current branding scope.

**Alternatives Rejected:**

| Approach | Reason Rejected |
|----------|----------------|
| Static pre-rendered ASCII text string | Brittle — must be manually updated whenever the product name or version changes; violates Constitution Principle VI |
| Custom ASCII renderer | Unnecessary complexity; reinvents functionality available in a stable, tested library |
| No header at all | Fails FR-002 explicitly |
