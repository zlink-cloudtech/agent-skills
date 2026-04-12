# Delete Command Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `skillkit delete <author>/<name>@<version> --force` CLI command that deletes a specific published skill version from the registry.

**Architecture:** New `DELETE /skills/:author/:name/:version` backend route (auth-protected, same token as upload) backed by `StorageService.deleteVersion()`. CLI command reads config token, validates the ref includes a version, requires `--force` flag, then calls new `RegistryClient.deleteSkill()`. Shell completion scripts are updated for all four shells.

**Tech Stack:** TypeScript, Express, Commander.js, Vitest (integration tests), Node.js `fs.promises.rm`

---

## File Map

| Action | File | Responsibility |
|--------|------|----------------|
| Modify | `backend/src/services/storage.ts` | Add `deleteVersion()` method |
| Modify | `backend/src/routes/skill-detail.ts` | Add `DELETE /:author/:name/:version` handler |
| Modify | `cli/src/lib/registry-client.ts` | Add `deleteSkill()` method |
| Create | `cli/src/commands/delete.ts` | `skillkit delete` command |
| Modify | `cli/src/index.ts` | Register `delete` command |
| Modify | `cli/src/commands/completion.ts` | Add `delete` to bash/zsh/fish/PS completion |
| Create | `tests/integration/delete.test.ts` | Integration tests for delete |
| Modify | `skills/zlink-cloudtech/skillkit-guide/references/cli-commands.md` | Document new command |
| Modify | `skills/zlink-cloudtech/skillkit-guide/skill.json` | Bump version patch→minor (new content) |
| Modify | `AGENTS.md` | Add `delete` to commands table and routes table |

---

## Task 1: StorageService.deleteVersion()

**Files:**
- Modify: `backend/src/services/storage.ts` (after `exists()` method, ~line 177)

- [ ] **Step 1: Add `deleteVersion` method**

In `backend/src/services/storage.ts`, after the `exists()` method, add:

```typescript
/** Delete a specific version and clean up empty parent directories. */
async deleteVersion(author: string, name: string, version: string): Promise<void> {
  const dir = this.versionDir(author, name, version);
  await fs.promises.rm(dir, { recursive: true, force: false });

  // Clean up downloads.json entry
  const countsPath = path.join(this.skillDir(author, name), "downloads.json");
  try {
    const content = await fs.promises.readFile(countsPath, "utf8");
    const counts = JSON.parse(content) as Record<string, number>;
    delete counts[version];
    await fs.promises.writeFile(countsPath, JSON.stringify(counts, null, 2));
  } catch {
    // downloads.json may not exist — ignore
  }

  // Remove <author>/<name>/ dir if now empty (no version subdirs remain)
  const skillDir = this.skillDir(author, name);
  const remaining = await fs.promises.readdir(skillDir).catch(() => [] as string[]);
  const versionDirs = remaining.filter((f) => f !== "downloads.json");
  if (versionDirs.length === 0) {
    await fs.promises.rm(skillDir, { recursive: true, force: true });

    // Remove <author>/ dir if now empty
    const authorDir = path.join(this.storageDir, author);
    const authorContents = await fs.promises.readdir(authorDir).catch(() => [] as string[]);
    if (authorContents.length === 0) {
      await fs.promises.rm(authorDir, { recursive: true, force: true });
    }
  }
}
```

- [ ] **Step 2: Commit**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
git add backend/src/services/storage.ts
git commit -m "feat(backend): add StorageService.deleteVersion()

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 2: DELETE route in skill-detail router

**Files:**
- Modify: `backend/src/routes/skill-detail.ts`

- [ ] **Step 1: Import requireAuth**

At the top of `backend/src/routes/skill-detail.ts`, add the import:

```typescript
import { requireAuth } from "../middleware/auth.js";
```

The full import section becomes:

```typescript
import fs from "node:fs";
import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import type { StorageService } from "../services/storage.js";
```

- [ ] **Step 2: Add DELETE handler**

After the existing download route (`router.get("/:author/:name/:version/download", ...)`) and before `return router;`, add:

```typescript
/** DELETE a specific version. Requires auth. */
router.delete("/:author/:name/:version", requireAuth, async (req, res, next) => {
  try {
    const { author, name, version } = req.params;
    const exists = await storage.exists(author, name, version);
    if (!exists) {
      res.status(404).json({ error: "Version not found" });
      return;
    }
    await storage.deleteVersion(author, name, version);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
```

- [ ] **Step 3: Commit**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
git add backend/src/routes/skill-detail.ts
git commit -m "feat(backend): add DELETE /skills/:author/:name/:version route

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 3: RegistryClient.deleteSkill()

**Files:**
- Modify: `cli/src/lib/registry-client.ts` (after `uploadSkill()`)

- [ ] **Step 1: Add deleteSkill method**

After the `uploadSkill()` method in `cli/src/lib/registry-client.ts`, add:

```typescript
/** Delete a specific skill version from the registry. Requires auth. */
async deleteSkill(author: string, name: string, version: string): Promise<void> {
  const url = `${this.baseUrl}/skills/${encodeURIComponent(author)}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`;
  const res = await this.fetch(url, {
    method: "DELETE",
    headers: this.authHeaders,
  });
  await this.assertOk(res);
}
```

- [ ] **Step 2: Commit**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
git add cli/src/lib/registry-client.ts
git commit -m "feat(cli): add RegistryClient.deleteSkill()

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 4: Integration tests for delete

**Files:**
- Create: `tests/integration/delete.test.ts`

- [ ] **Step 1: Write the test file**

Create `tests/integration/delete.test.ts`:

```typescript
import path from "node:path";
import fs from "node:fs";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Command } from "commander";
import { registerDelete } from "../../cli/src/commands/delete.js";
import { registerUpload } from "../../cli/src/commands/upload.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import * as configLib from "../../cli/src/lib/config-file.js";

describe("skillkit delete", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;
  let storageDir: string;

  beforeEach(async () => {
    envBackup = { ...process.env };
    const tmpDir = getPath();
    storageDir = path.join(tmpDir, "storage");
    process.env.STORAGE_DIR = storageDir;
    process.env.REGISTRY_TOKEN = "test-token";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = "test-token";
  });

  afterEach(async () => {
    await server?.close();
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
  });

  async function runUpload(): Promise<void> {
    const program = new Command().exitOverride();
    registerUpload(program);
    await program.parseAsync(["node", "skillkit", "upload", MOCK_SKILL_DIR]);
  }

  async function runDelete(args: string[]): Promise<void> {
    const program = new Command().exitOverride();
    registerDelete(program);
    await program.parseAsync(["node", "skillkit", ...args]);
  }

  it("AC1: deletes a specific version when --force is provided", async () => {
    await runUpload();
    const skillJson = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "skill.json");
    await expect(fs.promises.access(skillJson)).resolves.toBeUndefined();

    await runDelete(["delete", "anthropics/mock-skill@0.1.0", "--force"]);
    expect(process.exitCode).toBeUndefined();
    await expect(fs.promises.access(skillJson)).rejects.toThrow();
  });

  it("AC2: exits with error and no deletion when --force is omitted", async () => {
    await runUpload();
    const stderrChunks: string[] = [];
    const origWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = (chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    };

    await runDelete(["delete", "anthropics/mock-skill@0.1.0"]);
    process.stderr.write = origWrite;

    expect(process.exitCode).toBe(1);
    const stderr = stderrChunks.join("");
    expect(stderr).toContain("--force");
    const skillJson = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "skill.json");
    await expect(fs.promises.access(skillJson)).resolves.toBeUndefined();
  });

  it("AC3: exits with error when ref has no version", async () => {
    const stderrChunks: string[] = [];
    const origWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = (chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    };

    await runDelete(["delete", "anthropics/mock-skill", "--force"]);
    process.stderr.write = origWrite;

    expect(process.exitCode).toBe(1);
    expect(stderrChunks.join("")).toContain("@version");
  });

  it("AC4: exits with error when version does not exist", async () => {
    const stderrChunks: string[] = [];
    const origWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = (chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    };

    await runDelete(["delete", "anthropics/mock-skill@9.9.9", "--force"]);
    process.stderr.write = origWrite;

    expect(process.exitCode).toBe(1);
    expect(stderrChunks.join("")).toContain("404");
  });

  it("AC5: exits with error when no token is configured", async () => {
    delete process.env.SKILLKIT_TOKEN;
    vi.spyOn(configLib, "readConfig").mockResolvedValue({
      registry: server.baseUrl,
      token: undefined,
    });

    const stderrChunks: string[] = [];
    const origWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = (chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    };

    await runDelete(["delete", "anthropics/mock-skill@0.1.0", "--force"]);
    process.stderr.write = origWrite;

    expect(process.exitCode).toBe(1);
    expect(stderrChunks.join("")).toContain("token");
  });

  it("AC6: exits with 401 error when token is wrong", async () => {
    await runUpload();
    process.env.SKILLKIT_TOKEN = "wrong-token";

    const stderrChunks: string[] = [];
    const origWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = (chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    };

    await runDelete(["delete", "anthropics/mock-skill@0.1.0", "--force"]);
    process.stderr.write = origWrite;

    expect(process.exitCode).toBe(1);
    expect(stderrChunks.join("")).toContain("401");
  });
});
```

- [ ] **Step 2: Run tests — expect FAIL (delete.ts not yet created)**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test -- --reporter=verbose tests/integration/delete.test.ts 2>&1 | tail -20
```

Expected: compilation/import error because `cli/src/commands/delete.ts` doesn't exist yet.

- [ ] **Step 3: Add missing `vi` import to test file**

The test uses `vi.spyOn`. Add to the imports in `tests/integration/delete.test.ts`:

```typescript
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
```

(Replace the existing import line that doesn't include `vi`.)

- [ ] **Step 4: Commit failing tests**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
git add tests/integration/delete.test.ts
git commit -m "test: add failing integration tests for skillkit delete

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 5: CLI delete command

**Files:**
- Create: `cli/src/commands/delete.ts`

- [ ] **Step 1: Create the command file**

Create `cli/src/commands/delete.ts`:

```typescript
import type { Command } from "commander";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { parseRef } from "../types/index.js";

/** skillkit delete <ref> --force */
export function registerDelete(program: Command): void {
  program
    .command("delete <ref>")
    .description("Delete a specific published skill version from the registry")
    .option("--force", "Confirm deletion (required)")
    .action(async (ref: string, options: { force?: boolean }) => {
      try {
        let parsed: ReturnType<typeof parseRef>;
        try {
          parsed = parseRef(ref);
        } catch (err) {
          process.stderr.write(`Error: ${(err as Error).message}\n`);
          process.exitCode = 1;
          return;
        }

        if (!parsed.version) {
          process.stderr.write(
            `Error: ref must include @version (e.g. ${parsed.author}/${parsed.name}@1.0.0)\n`,
          );
          process.exitCode = 1;
          return;
        }

        if (!options.force) {
          process.stderr.write(
            `This will permanently delete ${ref} from the registry.\n` +
              `Run with --force to confirm deletion.\n`,
          );
          process.exitCode = 1;
          return;
        }

        const config = await readConfig();
        if (!config.token) {
          process.stderr.write(
            "Error: no token configured. Run 'skillkit config set-token <token>' first.\n",
          );
          process.exitCode = 1;
          return;
        }

        const client = new RegistryClient(config.registry, config.token);
        await client.deleteSkill(parsed.author, parsed.name, parsed.version);
        process.stdout.write(`✓ Deleted ${ref} from the registry.\n`);
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
```

- [ ] **Step 2: Run the tests — expect PASS**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test -- --reporter=verbose tests/integration/delete.test.ts 2>&1 | tail -30
```

Expected: All 6 tests pass (AC1–AC6).

- [ ] **Step 3: Commit**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
git add cli/src/commands/delete.ts
git commit -m "feat(cli): add skillkit delete command

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 6: Register delete command in CLI index

**Files:**
- Modify: `cli/src/index.ts`

- [ ] **Step 1: Add import and registration**

In `cli/src/index.ts`, add the import after the existing imports:

```typescript
import { registerDelete } from "./commands/delete.js";
```

And add the registration call after `registerAdd(program);`:

```typescript
registerDelete(program);
```

- [ ] **Step 2: Run full test suite to confirm no regressions**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test 2>&1 | tail -20
```

Expected: All tests pass.

- [ ] **Step 3: Commit**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
git add cli/src/index.ts
git commit -m "feat(cli): register delete command in CLI

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 7: Shell completion scripts

**Files:**
- Modify: `cli/src/commands/completion.ts`

The file has four shell completion blocks. Each needs `delete` added.

### 7a: Bash completion

- [ ] **Step 1: Add `delete` to bash commands string (line 17)**

Change:
```bash
local commands="download upload list show init config add sync installed completion help"
```
To:
```bash
local commands="download upload list show init config add sync installed delete completion help"
```

- [ ] **Step 2: Add `delete` case to bash switch block**

Find the `case` block for individual commands (around the `upload)` case). After the `upload)` case block, add:

```bash
    delete)
      _filter_used_options "--force"
      COMPREPLY=($(compgen -W "$available_opts" -- "$cur"))
      return 0
      ;;
```

### 7b: Zsh completion

- [ ] **Step 3: Add `delete` to zsh commands array (around line 273)**

Add after `'completion:Output shell completion script'`:
```
'delete:Delete a specific published skill version from the registry'
```

- [ ] **Step 4: Add `delete` case to zsh args block (around line 288)**

After the `upload)` case, add:
```zsh
        delete)
          _arguments \
            '*:skill ref:_skillkit_complete_all_refs' \
            '--force[confirm deletion]'
          ;;
```

### 7c: Fish completion

- [ ] **Step 5: Update fish `commands` variable (line 354)**

Change:
```fish
set -l commands download upload list show init config add sync installed completion help
```
To:
```fish
set -l commands download upload list show init config add sync installed delete completion help
```

- [ ] **Step 6: Add fish completions for delete command**

After the `# init options` block, add:

```fish
# delete options
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a delete     -d "Delete a specific published skill version"
complete -c skillkit -n "__fish_seen_subcommand_from delete; and not string match -q -- '-*' (commandline -ct)" -a "(__skillkit_all_refs)" -d "Skill ref" -f
complete -c skillkit -n "__fish_seen_subcommand_from delete; and not __fish_option_seen --force" -l force -d "Confirm deletion"
```

### 7d: PowerShell completion

- [ ] **Step 7: Add `delete` to PS commands array (around line 504)**

After `@{ name = 'installed'; help = 'List locally installed skills' }`, add:
```powershell
      @{ name = 'delete';     help = 'Delete a specific published skill version' }
```

- [ ] **Step 8: Add delete case to PS switch block**

After the `'installed'` case block, add:
```powershell
    'delete' {
      if (-not $wordToComplete.StartsWith('-')) {
        @(Get-SkillkitRefs) + @(Get-LocalSkillkitRefs) | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ 'Skill ref' }
        return
      }
      $opts = @('--force') | Where-Object { -not (Test-FlagUsed $_) }
      $opts | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ $_ }
    }
```

- [ ] **Step 9: Run completion tests**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test -- --reporter=verbose tests/integration/completion.test.ts 2>&1 | tail -30
```

Expected: All existing tests pass. (A new test for delete will be added next.)

- [ ] **Step 10: Add completion test for delete**

In `tests/integration/completion.test.ts`, find the test that checks all commands are present in each shell, and add `delete` to the expected commands list. Also add a test asserting `--force` appears in the delete section of bash and fish outputs.

Specifically, find each assertion that tests `download`, `upload`, etc. are present and add:
```typescript
expect(output).toContain("delete");
```

And add a test:
```typescript
it("delete --force flag is present in bash completion", async () => {
  const { stdout } = await runCompletion(["completion", "bash"]);
  expect(stdout).toContain("--force");
});
```

- [ ] **Step 11: Run completion tests again**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test -- --reporter=verbose tests/integration/completion.test.ts 2>&1 | tail -20
```

Expected: All tests pass including new ones.

- [ ] **Step 12: Commit**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
git add cli/src/commands/completion.ts tests/integration/completion.test.ts
git commit -m "feat(completion): add delete command to shell completions

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 8: Documentation updates

**Files:**
- Modify: `skills/zlink-cloudtech/skillkit-guide/references/cli-commands.md`
- Modify: `skills/zlink-cloudtech/skillkit-guide/skill.json`
- Modify: `AGENTS.md`

- [ ] **Step 1: Add delete section to cli-commands.md**

After the `## skillkit upload <dir>` section, add:

```markdown
## `skillkit delete <ref> --force`

Delete a specific published skill version from the registry. Requires the same auth token as upload.

**Options:**
- `--force` — Required confirmation flag; without it the command exits with an error message.

**Behavior:**
- `<ref>` must include `@version` (e.g. `anthropics/mcp-builder@1.2.0`); omitting the version is an error.
- Without `--force`: prints a warning and exits with code 1.
- With `--force`: calls `DELETE /skills/:author/:name/:version`, prints `✓ Deleted ...` on success.
- Requires a configured token (`SKILLKIT_TOKEN` env var or `skillkit config set-token`).

**Examples:**
```
skillkit delete anthropics/mcp-builder@1.2.0 --force
```
```

- [ ] **Step 2: Bump skillkit-guide skill.json version from 1.3.0 to 1.4.0**

In `skills/zlink-cloudtech/skillkit-guide/skill.json`, change:
```json
"version": "1.3.0",
```
to:
```json
"version": "1.4.0",
```

- [ ] **Step 3: Update AGENTS.md — CLI commands table**

In `AGENTS.md`, after the `skillkit upload <dir>` row, add:

```
| `skillkit delete <ref> --force` | Delete a specific published skill version from the registry; `<ref>` must include `@version`; `--force` required |
```

- [ ] **Step 4: Update AGENTS.md — Registry routes table**

After the `POST /skills` row, add:

```
| `DELETE` | `/skills/:author/:name/:version` | **Required** | Delete a specific skill version |
```

- [ ] **Step 5: Update AGENTS.md — Auth model section**

After `- POST /skills — always requires...`, add:

```
- `DELETE /skills/:author/:name/:version` — always requires `Authorization: Bearer <token>`
```

- [ ] **Step 6: Commit**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
git add skills/zlink-cloudtech/skillkit-guide/references/cli-commands.md
git add skills/zlink-cloudtech/skillkit-guide/skill.json
git add AGENTS.md
git commit -m "docs: document skillkit delete command

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 9: Final verification

- [ ] **Step 1: Run full test suite**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test 2>&1 | tail -30
```

Expected: All tests pass.

- [ ] **Step 2: Type-check**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm lint 2>&1 | tail -20
```

Expected: No errors.

- [ ] **Step 3: Build**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm build 2>&1 | tail -20
```

Expected: Build succeeds.

- [ ] **Step 4: Smoke test CLI help**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
npx tsx cli/src/index.ts delete --help
```

Expected output:
```
Usage: skillkit delete [options] <ref>

Delete a specific published skill version from the registry

Options:
  --force   Confirm deletion (required)
  -h, --help  display help for command
```
