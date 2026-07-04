# Skill Package Upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add explicit `.skill` packaging and unified upload behavior while keeping registry storage and installation compatible with the existing tar.gz archive flow.

**Architecture:** Extend the CLI around a package-first helper layer instead of inventing a new archive format. Keep the registry and installer content model archive-based, but update command contracts, filenames, response headers, and docs so `.skill` is the standard visible package artifact and `.tgz` remains compatibility-only.

**Tech Stack:** TypeScript, Commander, Express, tar, Vitest, Markdown docs

---

### Task 1: Lock the package contract in tests

**Files:**
- Modify: `tests/integration/upload.test.ts`
- Modify: `tests/integration/download.test.ts`
- Modify: `tests/integration/show.test.ts`

- [ ] **Step 1: Add failing upload-path tests for `.skill` and legacy `.tgz`**

```ts
it("uploads a prebuilt .skill package", async () => {
  const skillDir = await createDefaultUploadFixture(getPath());
  const packagePath = await packSkill(skillDir, { extension: ".skill" });
  await runUpload(["upload", packagePath]);
  expect(process.exitCode).toBeUndefined();
});

it("uploads a legacy .tgz package", async () => {
  const skillDir = await createDefaultUploadFixture(getPath());
  const packagePath = await packSkill(skillDir, { extension: ".tgz" });
  await runUpload(["upload", packagePath]);
  expect(process.exitCode).toBeUndefined();
});
```

- [ ] **Step 2: Add failing assertions for `.skill` download naming**

```ts
expect(downloadRes.headers.get("content-disposition") ?? "").toContain(".skill");
```

- [ ] **Step 3: Run the focused upload/download tests and confirm they fail**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills/tests && pnpm test -- integration/upload.test.ts integration/download.test.ts integration/show.test.ts`
Expected: FAIL because `upload` only accepts directories and download headers still use `skill.tgz`

### Task 2: Implement CLI package helpers and commands

**Files:**
- Modify: `cli/src/lib/packager.ts`
- Create: `cli/src/commands/pack.ts`
- Modify: `cli/src/commands/upload.ts`
- Modify: `cli/src/index.ts`

- [ ] **Step 1: Extend packager API to support named output and extension selection**

```ts
export interface PackSkillOptions {
  outFile?: string;
  extension?: ".skill" | ".tgz";
}

export async function packSkill(dir: string, options: PackSkillOptions = {}): Promise<string> {
  const manifest = await readSkillManifest(dir);
  const namespace = manifest.organization ?? manifest.author;
  const extension = options.extension ?? ".skill";
  const targetFile = options.outFile ?? path.join(
    os.tmpdir(),
    `${namespace}-${manifest.name}-${manifest.version}${extension}`,
  );
  // create gzip tar archive at targetFile
  return targetFile;
}
```

- [ ] **Step 2: Add a dedicated `pack` command**

```ts
program
  .command("pack <dir>")
  .description("Package a skill directory into a .skill archive")
  .option("-o, --out <path>", "Write package to an explicit path")
  .action(async (dir, options) => {
    const packagePath = await packSkill(dir, { outFile: options.out });
    process.stdout.write(`Created package ${packagePath}\n`);
  });
```

- [ ] **Step 3: Refactor `upload` to accept directory, `.skill`, and `.tgz` inputs**

```ts
const stats = await fs.promises.stat(inputPath);
if (stats.isDirectory()) {
  process.stdout.write("Packing skill...\n");
  packagePath = await packSkill(inputPath);
  process.stdout.write(`Created package ${packagePath}\n`);
} else if (inputPath.endsWith(".skill") || inputPath.endsWith(".tgz")) {
  packagePath = inputPath;
  process.stdout.write(`Using package ${packagePath}\n`);
} else {
  throw new Error(`Unsupported upload input: ${inputPath}`);
}
process.stdout.write(`Uploading package ${packagePath}...\n`);
```

- [ ] **Step 4: Register the new command and keep CLI help coherent**

```ts
import { registerPack } from "./commands/pack.js";

registerPack(program);
```

- [ ] **Step 5: Run the same focused tests and confirm they pass**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills/tests && pnpm test -- integration/upload.test.ts integration/download.test.ts integration/show.test.ts`
Expected: PASS for the new package input and naming assertions

### Task 3: Align registry and installer naming with `.skill`

**Files:**
- Modify: `backend/src/routes/skills.ts`
- Modify: `backend/src/routes/skill-detail.ts`
- Modify: `cli/src/lib/registry-client.ts`
- Modify: `cli/src/lib/installer.ts`

- [ ] **Step 1: Update upload multipart filename and download response naming**

```ts
formData.append("tarball", blob, "skill.skill");

res.setHeader("Content-Disposition", 'attachment; filename="skill.skill"');
```

- [ ] **Step 2: Rename user-facing download temp files and comments to package terminology**

```ts
const tempPath = path.join(os.tmpdir(), `skillkit-dl-${Date.now()}-${name}.skill`);
// Download a skill package, verify checksum, and unpack it to installDir.
```

- [ ] **Step 3: Keep backend extraction logic extension-agnostic while preserving storage compatibility**

```ts
// Accept uploaded archive content regardless of whether the original filename
// ends in .skill or .tgz; validation still depends on successful extraction.
await tar.x({ file: tarballPath, cwd: extractDir });
```

- [ ] **Step 4: Run focused tests for upload/download/install behavior**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills/tests && pnpm test -- integration/upload.test.ts integration/download.test.ts integration/show.test.ts integration/sync.test.ts`
Expected: PASS with `.skill` naming while existing archive extraction remains intact

### Task 4: Update docs and skill guidance to the package-first workflow

**Files:**
- Modify: `README.md`
- Modify: `docs/quickstart.md`
- Modify: `docs/api-reference.md`
- Modify: `skills/anthropics/skill-creator/SKILL.md`

- [ ] **Step 1: Rewrite CLI usage examples around `skillkit pack` and `.skill`**

```md
skillkit pack <path-to-skill>              # Build a .skill package
skillkit upload <path-to-skill-or-package> # Share a skill directory or package
```

- [ ] **Step 2: Update registry API docs to describe `.skill` as the standard package and `.tgz` as compatibility-only**

```md
| `tarball` | file | Yes | The skill package. Standard extension: `.skill`; `.tgz` remains accepted for compatibility. |
```

- [ ] **Step 3: Fix `skill-creator` packaging text to match the real CLI contract**

```md
Run `skillkit pack <path/to/skill-folder>` to produce a `.skill` package.
Run `skillkit upload <path/to/skill-folder-or-package>` to publish it.
```

- [ ] **Step 4: Run targeted documentation validation and one end-to-end CLI test**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills && pnpm exec markdownlint-cli2 README.md docs/quickstart.md docs/api-reference.md skills/anthropics/skill-creator/SKILL.md`
Expected: PASS

- [ ] **Step 5: Run the final focused verification set**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills/tests && pnpm test -- integration/upload.test.ts integration/download.test.ts integration/show.test.ts integration/sync.test.ts`
Expected: PASS