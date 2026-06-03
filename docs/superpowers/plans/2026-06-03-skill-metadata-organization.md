# Skill Metadata Organization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an optional `organization` field to `SKILL.md` metadata while keeping `name` as plain `skill-name`, and preserve existing registry and CLI behavior through explicit compatibility logic.

**Architecture:** Update the manifest contract first, then thread the new field through both frontmatter parsers, and finally repair the runtime paths that currently assume `manifest.name` already contains `author/name`. Registry persistence should derive its namespace explicitly as `organization ?? author` so old manifests keep working while new manifests can publish as `organization/name`.

**Tech Stack:** TypeScript, pnpm workspaces, Vitest, Express, filesystem-backed registry storage.

---

## File Map

- Modify: `cli/src/types/skill.ts` — add `organization?: string` to the CLI manifest type.
- Modify: `backend/src/types/skill.ts` — add `organization?: string` to the backend manifest type.
- Modify: `cli/src/lib/skill-frontmatter.ts` — parse and validate plain `name` plus optional `organization`.
- Modify: `backend/src/lib/skill-frontmatter.ts` — mirror the CLI parser changes.
- Modify: `backend/src/routes/skills.ts` — stop splitting `manifest.name`; derive namespace explicitly.
- Modify: `backend/src/services/storage.ts` — store skills under `organization ?? author` and `name`.
- Modify: `cli/src/lib/catalog.ts` — display local skill ownership from `organization ?? author` and use plain manifest `name` where appropriate.
- Modify: `tests/skills/skill-creator.test.ts` — assert the new frontmatter contract.
- Modify: `tests/integration/local-scanner.test.ts` — cover parser compatibility for `organization`.
- Modify: `tests/integration/upload.test.ts` — cover upload/storage compatibility for both new and old manifests.
- Modify: `tests/fixtures/mock-skill/SKILL.md` — switch fixture to plain `name` + `organization`.
- Modify: `tests/fixtures/local-skills/my-tool/SKILL.md` — switch fixture to plain `name` + `organization`.
- Modify: `skills/anthropics/skill-creator/SKILL.md` — update the sample skill to the preferred manifest format.
- Modify: `AGENTS.md` — document the frontmatter change.
- Modify: `docs/architecture.md` — remove the old `author/name` rule from the manifest schema.

### Task 1: Lock The New Manifest Contract With Failing Tests

**Files:**
- Modify: `tests/skills/skill-creator.test.ts`
- Modify: `tests/integration/local-scanner.test.ts`
- Modify: `tests/fixtures/local-skills/my-tool/SKILL.md`

- [ ] **Step 1: Write the failing contract tests for plain `name` and optional `organization`**

Update `tests/skills/skill-creator.test.ts` so the frontmatter contract matches the new design:

```ts
it("'name' is a plain skill slug", () => {
  expect(frontmatter.name).toMatch(/^[a-z0-9_-]+$/);
});

it("'organization' is optional but must be a slug when present", () => {
  if (frontmatter.organization != null) {
    expect(frontmatter.organization).toMatch(/^[a-z0-9_-]+$/);
  }
});

it("only contains allowed frontmatter keys", () => {
  const ALLOWED = new Set([
    "name",
    "organization",
    "description",
    "version",
    "author",
    "license",
    "allowed-tools",
    "metadata",
    "tags",
  ]);
  const unexpected = Object.keys(frontmatter).filter((k) => !ALLOWED.has(k));
  expect(unexpected).toEqual([]);
});
```

Update `tests/integration/local-scanner.test.ts` with a YAML-frontmatter case that exercises the parser directly instead of the legacy `author/name` assumption:

```ts
it("T006-organization-field: accepts plain name plus organization", async () => {
  const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
  const tmpDir = getPath();
  const localSkillsDir = path.join(tmpDir, "skills.local");
  await fs.promises.mkdir(path.join(localSkillsDir, "named-skill"), { recursive: true });
  await fs.promises.writeFile(
    path.join(localSkillsDir, "named-skill", "SKILL.md"),
    [
      "---",
      'name: named-skill',
      'organization: anthropics',
      'description: Local parser test fixture',
      'version: "1.0.0"',
      'author: fixture-author',
      'license: MIT',
      'tags: ["local"]',
      "---",
      "",
      "# Named Skill",
      "",
    ].join("\n"),
  );

  const [entry] = await scanLocalSkills(tmpDir);
  expect(entry.manifest.name).toBe("named-skill");
  expect(entry.manifest.organization).toBe("anthropics");
});
```

Replace the fixture frontmatter in `tests/fixtures/local-skills/my-tool/SKILL.md` with:

```yaml
---
name: my-tool
organization: test
description: A local tool skill for testing
version: "1.0.0"
author: test
license: MIT
tags:
  - local
  - tool
---
```

- [ ] **Step 2: Run the targeted tests and confirm they fail for the old assumptions**

Run:

```bash
pnpm --filter @zlink-cloudtech/skillkit-tests exec vitest run tests/skills/skill-creator.test.ts tests/integration/local-scanner.test.ts
```

Expected: FAIL with at least one of these signals:
- `name` still expected to match `author/name`
- parser rejects plain `name`
- `organization` is missing from parsed manifest types

- [ ] **Step 3: Implement the minimal manifest/type/parser changes**

Update both manifest type definitions in `cli/src/types/skill.ts` and `backend/src/types/skill.ts`:

```ts
export interface SkillManifest {
  /** Format: "<skill-name>" */
  name: string;
  /** Optional owner namespace used to derive a qualified skill identifier */
  organization?: string;
  version: string;
  description: string;
  author: string;
  tags: string[];
  license: string;
  files?: string[];
  draft?: boolean;
}
```

Update both frontmatter parsers to validate plain skill names and read `organization`:

```ts
const NAME_REGEX = /^[a-z0-9_-]+$/;
const ORGANIZATION_REGEX = /^[a-z0-9_-]+$/;

const organization = frontmatter.organization as string | undefined;

if (name && !NAME_REGEX.test(name)) {
  throw new Error(`SKILL.md name "${name}" must match ^[a-z0-9_-]+$`);
}

if (organization && !ORGANIZATION_REGEX.test(organization)) {
  throw new Error(
    `SKILL.md organization "${organization}" must match ^[a-z0-9_-]+$`,
  );
}

return {
  name: String(name),
  organization: organization ? String(organization) : undefined,
  version: String(version),
  description: String(description),
  author: String(author),
  tags,
  license: String(license),
  files,
  draft,
};
```

- [ ] **Step 4: Re-run the same targeted tests and confirm green**

Run:

```bash
pnpm --filter @zlink-cloudtech/skillkit-tests exec vitest run tests/skills/skill-creator.test.ts tests/integration/local-scanner.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the parser contract slice**

Run:

```bash
git add tests/skills/skill-creator.test.ts tests/integration/local-scanner.test.ts tests/fixtures/local-skills/my-tool/SKILL.md cli/src/types/skill.ts backend/src/types/skill.ts cli/src/lib/skill-frontmatter.ts backend/src/lib/skill-frontmatter.ts
git commit -m "feat: add organization field to skill manifests"
```

### Task 2: Make Upload And Storage Derive Namespace Explicitly

**Files:**
- Modify: `tests/integration/upload.test.ts`
- Modify: `tests/fixtures/mock-skill/SKILL.md`
- Modify: `backend/src/routes/skills.ts`
- Modify: `backend/src/services/storage.ts`

- [ ] **Step 1: Write the failing upload/storage tests for new and old manifests**

Update `tests/fixtures/mock-skill/SKILL.md` to the preferred format:

```yaml
---
name: "mock-skill"
organization: "anthropics"
version: "0.1.0"
description: "Mock skill for integration testing"
author: "anthropics"
tags: ["testing"]
license: "MIT"
---
```

Add a compatibility test to `tests/integration/upload.test.ts` that verifies old manifests without `organization` still publish under `author/name`:

```ts
it("AC7: falls back to author when organization is absent", async () => {
  const tmpDir = getPath();
  const skillDir = path.join(tmpDir, "legacy-skill");
  await fs.promises.cp(MOCK_SKILL_DIR, skillDir, { recursive: true });

  const manifestPath = path.join(skillDir, "SKILL.md");
  const raw = await fs.promises.readFile(manifestPath, "utf8");
  const { frontmatter, body } = parseSkillMd(raw);
  delete frontmatter.organization;
  frontmatter.author = "legacy-owner";
  frontmatter.name = "legacy-skill";
  frontmatter.version = "0.2.0";
  await fs.promises.writeFile(manifestPath, renderSkillMd(frontmatter, body), "utf8");

  await runUpload(["upload", skillDir]);

  const storedPath = path.join(storageDir, "legacy-owner", "legacy-skill", "0.2.0", "SKILL.md");
  await expect(fs.promises.access(storedPath)).resolves.toBeUndefined();
});
```

Keep the existing success-path assertions but make them target `storage/anthropics/mock-skill/0.1.0/SKILL.md` based on `organization` + `name` rather than a composite `manifest.name`.

- [ ] **Step 2: Run the upload tests and confirm the namespace split currently fails**

Run:

```bash
pnpm --filter @zlink-cloudtech/skillkit-tests exec vitest run tests/integration/upload.test.ts
```

Expected: FAIL because `backend/src/routes/skills.ts` and `backend/src/services/storage.ts` still do `manifest.name.split("/")`.

- [ ] **Step 3: Implement explicit namespace derivation in backend upload/storage**

In `backend/src/routes/skills.ts`, replace the slash-based validation and split with explicit owner derivation:

```ts
const NAME_REGEX = /^[a-z0-9_-]+$/;

function resolveStorageOwner(manifest: SkillManifest): string {
  return (manifest.organization ?? manifest.author).trim();
}

if (!NAME_REGEX.test(manifest.name)) {
  res.status(400).json({ error: "SKILL.md name must match ^[a-z0-9_-]+$" });
  return;
}

const author = resolveStorageOwner(manifest);
const name = manifest.name;
```

In `backend/src/services/storage.ts`, mirror the same storage rule:

```ts
function resolveStorageOwner(manifest: SkillManifest): string {
  return manifest.organization?.trim() || manifest.author;
}

async saveSkill(manifest: SkillManifest, tarballPath: string): Promise<void> {
  const author = resolveStorageOwner(manifest);
  const name = manifest.name;
  const dir = this.versionDir(author, name, manifest.version);
  // existing body unchanged
}
```

Do not change public API route shapes in this task. The registry should still expose paths as `/skills/:author/:name/...`; this change only corrects how `author` and `name` are sourced from the manifest.

- [ ] **Step 4: Re-run the upload tests and then the list/show regression slice**

Run:

```bash
pnpm --filter @zlink-cloudtech/skillkit-tests exec vitest run tests/integration/upload.test.ts tests/integration/list.test.ts tests/integration/show.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the registry compatibility slice**

Run:

```bash
git add tests/integration/upload.test.ts tests/fixtures/mock-skill/SKILL.md backend/src/routes/skills.ts backend/src/services/storage.ts
git commit -m "fix: derive registry namespace from organization metadata"
```

### Task 3: Align Catalog Display And Repository Documentation

**Files:**
- Modify: `cli/src/lib/catalog.ts`
- Modify: `skills/anthropics/skill-creator/SKILL.md`
- Modify: `AGENTS.md`
- Modify: `docs/architecture.md`
- Modify: `tests/integration/catalog-entry.test.ts`

- [ ] **Step 1: Write the failing catalog/doc tests and update the sample skill manifest**

Update `skills/anthropics/skill-creator/SKILL.md` to:

```yaml
---
name: skill-creator
organization: anthropics
description: Creates and improves AI agent skills with specialized knowledge, workflows, or tool integrations. Use when (1) creating a new skill from scratch, (2) updating or iterating on an existing skill, (3) writing SKILL.md frontmatter and description for discoverability, (4) deciding how to structure scripts, references, and assets for context efficiency, (5) testing or bulletproofing a discipline-enforcing skill against rationalization, or (6) packaging a skill for distribution.
version: "1.0.0"
author: zlink-cloudtech
license: Complete terms in LICENSE.txt
---
```

Add a local-display assertion to `tests/integration/catalog-entry.test.ts` that locks the ownership fallback rule for UI-facing data:

```ts
import path from "node:path";
import { useTempDir } from "../helpers/fixtures.js";
import { createLocalSkillsDir } from "../helpers/localSkillFixture.js";

it("prefers organization over author for local skill ownership display", async () => {
  const { buildCatalogEntries } = await import("../../cli/src/lib/catalog.js");
  const { getPath } = useTempDir();
  const tmpDir = getPath();
  await createLocalSkillsDir(tmpDir, ["my-tool"]);

  const mockClient = {
    listSkills: async () => [],
  } as unknown as {
    listSkills: () => Promise<[]>;
    getVersion: (author: string, name: string, version: string) => Promise<never>;
  };

  const skillsBase = path.join(tmpDir, ".github", "skills");
  const entries = await buildCatalogEntries(mockClient as never, skillsBase, tmpDir);
  const localEntry = entries.find((entry) => entry.source === "local");

  expect(localEntry?.name).toBe("my-tool");
  expect(localEntry?.author).toBe("test");
  expect(localEntry?.ref).toBe("my-tool");
});
```

- [ ] **Step 2: Run the catalog and skill contract tests to capture the remaining failures**

Run:

```bash
pnpm --filter @zlink-cloudtech/skillkit-tests exec vitest run tests/integration/catalog-entry.test.ts tests/skills/skill-creator.test.ts
```

Expected: FAIL until local catalog display stops assuming `dirName`/`author` are the only ownership sources, or until docs/examples are synchronized.

- [ ] **Step 3: Implement the minimal catalog and docs updates**

In `cli/src/lib/catalog.ts`, update local entries to use manifest metadata explicitly:

```ts
return {
  ref: local.dirName,
  name: local.manifest.name,
  author: local.manifest.organization ?? local.manifest.author,
  latestVersion: local.manifest.version,
  description: local.manifest.description?.trim() || DESCRIPTION_FALLBACK,
  downloadCountDisplay: "—",
  isInstalled: !!installedVersion,
  source: "local",
  localPath: local.localPath,
  isDraft: local.manifest.draft === true,
};
```

Update `AGENTS.md` and `docs/architecture.md` so the documented schema reads `name: "<skill-name>"` plus optional `organization: "<owner>"`, and remove any regex or prose that still requires a slash inside frontmatter `name`.

- [ ] **Step 4: Run the broader verification slice**

Run:

```bash
pnpm --filter @zlink-cloudtech/skillkit-tests exec vitest run tests/skills/skill-creator.test.ts tests/integration/local-scanner.test.ts tests/integration/upload.test.ts tests/integration/list.test.ts tests/integration/show.test.ts tests/integration/catalog-entry.test.ts
pnpm --filter @zlink-cloudtech/skillkit lint
pnpm --filter @zlink-cloudtech/skills-registry lint
pnpm --filter @zlink-cloudtech/skillkit-tests lint
```

Expected: all commands PASS.

- [ ] **Step 5: Commit the documentation and display slice**

Run:

```bash
git add cli/src/lib/catalog.ts skills/anthropics/skill-creator/SKILL.md AGENTS.md docs/architecture.md tests/integration/catalog-entry.test.ts
git commit -m "docs: document skill organization metadata"
```

## Self-Review

- Spec coverage: this plan covers schema/types, both frontmatter parsers, upload/storage compatibility, local catalog display, repository examples, and documentation. The only explicit non-goal left unchanged is CLI ref parsing.
- Placeholder scan: the plan avoids `TODO`/`TBD`; every task includes concrete files, code fragments, and commands.
- Type consistency: the same field names are used throughout the plan: `name`, `organization`, `author`, `resolveStorageOwner`, and `SkillManifest.organization`.

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-06-03-skill-metadata-organization.md`. Two execution options:

**1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints

Which approach?