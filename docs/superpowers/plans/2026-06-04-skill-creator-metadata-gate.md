# Skill Creator Metadata Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Update the `anthropics/skill-creator` skill so both creating and updating skills enforce metadata-first information collection, and provide a helper script that reports missing required metadata with suggestions.

**Architecture:** Keep the behavior change localized to the skill package. Lock the new requirements with skill-specific tests, update `SKILL.md` so the workflow explicitly gates create/update on metadata completeness, and add a small deterministic validator script in `scripts/` for basic metadata checks and actionable missing-field output.

**Tech Stack:** Markdown skill content, Vitest skill tests, Python 3 helper script.

---

### Task 1: Lock metadata-gate requirements with tests

**Files:**
- Modify: `tests/skills/skill-creator.test.ts`
- Test: `tests/skills/skill-creator.test.ts`

- [ ] **Step 1: Write the failing test**

Add assertions that `SKILL.md` requires metadata collection before create/update, lists required fields (`name`, `description`, `organization`, `author`, `version`, `license`, scenario/goal), and references a metadata validation script.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills && pnpm exec vitest run tests/skills/skill-creator.test.ts`
Expected: FAIL with missing text assertions for metadata gate or script reference.

- [ ] **Step 3: Write minimal implementation**

Update `skills/anthropics/skill-creator/SKILL.md` to add a metadata-first gate, create/update preflight flow, required-field checklist, and a script reference.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills && pnpm exec vitest run tests/skills/skill-creator.test.ts`
Expected: PASS for the new metadata-gate assertions.

### Task 2: Add deterministic metadata validation helper

**Files:**
- Create: `skills/anthropics/skill-creator/scripts/check_metadata.py`
- Modify: `skills/anthropics/skill-creator/SKILL.md`
- Test: `tests/skills/skill-creator.test.ts`

- [ ] **Step 1: Write the failing test**

Add assertions that the helper script exists, is referenced from `SKILL.md`, and documents missing required metadata output.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills && pnpm exec vitest run tests/skills/skill-creator.test.ts`
Expected: FAIL because `check_metadata.py` does not exist yet.

- [ ] **Step 3: Write minimal implementation**

Create `check_metadata.py` to parse `SKILL.md` frontmatter, report missing required metadata fields and malformed values, and print optional suggestions for common fixes.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills && pnpm exec vitest run tests/skills/skill-creator.test.ts`
Expected: PASS for script existence and reference assertions.

### Task 3: Validate the helper script behavior directly

**Files:**
- Create: `skills/anthropics/skill-creator/scripts/check_metadata.py`

- [ ] **Step 1: Run the helper against the skill itself**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills && python3 skills/anthropics/skill-creator/scripts/check_metadata.py skills/anthropics/skill-creator/SKILL.md`
Expected: PASS / valid metadata output.

- [ ] **Step 2: Run the helper against a temporary invalid sample**

Run a one-shot shell command that writes a temporary invalid `SKILL.md` missing required fields, then execute the helper against it.
Expected: non-zero exit and explicit list of missing metadata fields.

- [ ] **Step 3: Run focused regression validation**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills && pnpm exec vitest run tests/skills/skill-creator.test.ts`
Expected: PASS.
