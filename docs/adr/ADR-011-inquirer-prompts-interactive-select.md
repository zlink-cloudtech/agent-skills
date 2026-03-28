# ADR-011 — Use @inquirer/prompts for Interactive Multi-Select

**Status**: Accepted  
**Date**: 2026-03-28  
**Feature**: Interactive Skill Selection (`feat/001-interactive-skill-select`)

---

## Context

The interactive download mode (`skillkit download` with no positional argument) requires:

1. A keyboard-driven, scrollable, multi-select list for skill browsing (FR-004)
2. An agent-type selection prompt (FR-003)
3. A final yes/no confirmation prompt (FR-011, FR-012)
4. A per-skill description review step after selection (FR-006)

The CLI is an ESM-only TypeScript project targeting Node.js ≥ 20. Any prompt library must be compatible with this module system and must support the keyboard semantics specified in the feature requirements (space to toggle, arrow-key navigation, enter to confirm).

A key limitation discovered during research: `@inquirer/prompts` `checkbox()` does not support a live side-panel that updates as focus moves within the list. This eliminates any implementation that tries to show skill descriptions inline during selection.

---

## Decision

Use `@inquirer/prompts` (`checkbox`, `select`, `confirm` prompts) as the sole interactive prompt library for the interactive download flow.

A dedicated **review step** is inserted between the `checkbox` selection and the final `confirm` prompt. This step iterates over the selected skills in sequence, printing each skill's name and description to stdout before the confirm prompt is shown. This satisfies FR-006 without requiring a live side-panel.

---

## Consequences

**Positive:**
- `@inquirer/prompts` is the modern, ESM-native successor to the widely-used `inquirer` package. It provides native support for Node.js ESM projects with no CommonJS shims required.
- The keyboard UX (space/arrow/enter) matches the feature specification exactly.
- The `select`, `checkbox`, and `confirm` primitives cover all prompt types needed by the feature.
- `ExitPromptError` is raised on `Ctrl+C`, enabling clean SIGINT handling with no stray error output.

**Negative / Trade-offs:**
- No live side-panel while the cursor moves in `checkbox` — description is shown in a separate review step post-selection (FR-006 design workaround).
- Adds a new runtime dependency to the `cli/` package (`@inquirer/prompts`).

**Alternatives Rejected:**

| Library | Reason Rejected |
|---------|----------------|
| `inquirer` (legacy monolith) | CommonJS-only; conflicts with ESM-only module system |
| `enquirer` | Not explicitly required; higher migration risk; less active maintenance |
| `@clack/prompts` | Limited multi-select checkbox support at the time of evaluation |
| Custom readline-based implementation | Unnecessary complexity; no benefit over established library |
