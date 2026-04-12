# Skill Update Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After any `skillkit` command completes, automatically scan all installed skill locations and notify the user if any registry skills have newer versions available, with exact `skillkit download` commands to update them.

**Architecture:** A new `skill-update-checker.ts` module scans 6 known install locations (3 global + 3 project-local), reads each `.skillkit-meta.json`, concurrently queries the registry for the latest version of each registry-sourced skill, and prints a formatted update notice to stderr. A helper `inferInstallArgs()` in `agent-paths.ts` reconstructs the correct CLI flags from an absolute path. Both CLI and skill update checks run concurrently via `Promise.all` in `index.ts`.

**Tech Stack:** TypeScript (ESM), Node.js fs.promises, global `fetch` with `AbortController`, chalk, vitest with `vi.spyOn`/`vi.stubGlobal`, existing `readMeta`/`readConfig`/`isNewerVersion` utilities.

---

## File Map

| Action | File | Responsibility |
|--------|------|---------------|
| Modify | `cli/src/lib/agent-paths.ts` | Add `inferInstallArgs(skillsBase): string` — reverse-maps absolute path to CLI flags |
| Create | `cli/src/lib/skill-update-checker.ts` | Scan all locations, filter checkable skills, concurrently query registry, print update notice |
| Modify | `cli/src/index.ts` | Run `checkForSkillUpdates()` in parallel with `checkForUpdates()` |
| Create | `tests/integration/skill-update-checker.test.ts` | Integration tests for all acceptance scenarios |

---

## Task 1: Add `inferInstallArgs()` to `agent-paths.ts`

**Files:**
- Modify: `cli/src/lib/agent-paths.ts`
- Test: `tests/integration/skill-update-checker.test.ts` (first describe block)

The function maps an absolute `skillsBase` path back to the CLI flags needed to install there:
- Global paths → `--global --agent <name>`
- Project-local paths (resolved from `process.cwd()`) → `--agent <name>`
- Unknown paths → `--output <path>`

- [ ] **Step 1: Write the failing test**

Create `tests/integration/skill-update-checker.test.ts`:

```typescript
import os from "node:os";
import path from "node:path";
import { describe, it, expect, afterEach, vi } from "vitest";
import { inferInstallArgs } from "../../cli/src/lib/agent-paths.js";

describe("inferInstallArgs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("global copilot path → --global --agent copilot", () => {
    const skillsBase = path.join(os.homedir(), ".copilot", "skills");
    expect(inferInstallArgs(skillsBase)).toBe("--global --agent copilot");
  });

  it("global claude path → --global --agent claude", () => {
    const skillsBase = path.join(os.homedir(), ".claude", "skills");
    expect(inferInstallArgs(skillsBase)).toBe("--global --agent claude");
  });

  it("global roo path → --global --agent roo", () => {
    const skillsBase = path.join(os.homedir(), ".roo", "skills");
    expect(inferInstallArgs(skillsBase)).toBe("--global --agent roo");
  });

  it("project-local copilot path → --agent copilot", () => {
    const skillsBase = path.join(process.cwd(), ".github", "skills");
    expect(inferInstallArgs(skillsBase)).toBe("--agent copilot");
  });

  it("project-local claude path → --agent claude", () => {
    const skillsBase = path.join(process.cwd(), ".claude", "skills");
    expect(inferInstallArgs(skillsBase)).toBe("--agent claude");
  });

  it("project-local roo path → --agent roo", () => {
    const skillsBase = path.join(process.cwd(), ".roo", "skills");
    expect(inferInstallArgs(skillsBase)).toBe("--agent roo");
  });

  it("unknown path → --output <path>", () => {
    const skillsBase = "/some/custom/skills/path";
    expect(inferInstallArgs(skillsBase)).toBe("--output /some/custom/skills/path");
  });

  it("path with trailing slash is normalised", () => {
    const skillsBase = path.join(os.homedir(), ".copilot", "skills") + "/";
    expect(inferInstallArgs(skillsBase)).toBe("--global --agent copilot");
  });
});
```

- [ ] **Step 2: Run tests to confirm failure**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test -- --reporter=verbose tests/integration/skill-update-checker.test.ts 2>&1 | head -30
```

Expected: `inferInstallArgs is not exported` or similar import error.

- [ ] **Step 3: Implement `inferInstallArgs` in `agent-paths.ts`**

Add after the existing `resolveInstallPath` function at the bottom of `cli/src/lib/agent-paths.ts`:

```typescript
/**
 * Reverse-map an absolute skillsBase path to the CLI flags that would produce it.
 * Used to generate update commands from installed skill metadata.
 *
 * Returns one of:
 *   "--global --agent <name>"   for known global (home-directory) paths
 *   "--agent <name>"            for known project-local paths (relative to cwd)
 *   "--output <path>"           for unrecognised custom paths
 */
export function inferInstallArgs(skillsBase: string): string {
  const normalised = path.resolve(skillsBase);

  // Check global paths (canonical agents only — aliases map to same physical path)
  for (const [agent, globalPath] of Object.entries(CANONICAL_AGENT_GLOBAL_PATHS)) {
    if (normalised === path.resolve(globalPath)) {
      return `--global --agent ${agent}`;
    }
  }

  // Check project-local paths (resolved against cwd)
  const cwd = process.cwd();
  for (const [agent, localRelPath] of Object.entries(CANONICAL_AGENT_PATHS)) {
    if (normalised === path.resolve(cwd, localRelPath)) {
      return `--agent ${agent}`;
    }
  }

  // Unknown path — emit explicit --output
  return `--output ${skillsBase}`;
}
```

Note: `CANONICAL_AGENT_GLOBAL_PATHS` and `CANONICAL_AGENT_PATHS` are already defined in the file but are not exported. Change their `const` declarations to `export const` so `inferInstallArgs` can reference them by name. (They are currently used only within `agent-paths.ts` via the computed `AGENT_PATHS` / `AGENT_GLOBAL_PATHS` exports.)

Actually, looking at the file, `CANONICAL_AGENT_GLOBAL_PATHS` and `CANONICAL_AGENT_PATHS` are internal constants. `inferInstallArgs` lives in the same file so it can access them directly — no export needed for them.

- [ ] **Step 4: Run tests to confirm they pass**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test -- --reporter=verbose tests/integration/skill-update-checker.test.ts 2>&1 | grep -E "✓|✗|PASS|FAIL"
```

Expected: all 8 `inferInstallArgs` tests pass.

- [ ] **Step 5: Commit**

```bash
git add cli/src/lib/agent-paths.ts tests/integration/skill-update-checker.test.ts
git commit -m "feat: add inferInstallArgs() to agent-paths for update command generation

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 2: Create `skill-update-checker.ts` — scan, filter, fetch, print

**Files:**
- Create: `cli/src/lib/skill-update-checker.ts`
- Test: `tests/integration/skill-update-checker.test.ts` (add to existing file)

- [ ] **Step 1: Write failing tests for `checkForSkillUpdates`**

Append to `tests/integration/skill-update-checker.test.ts`:

```typescript
import fs from "node:fs";
import { useTempDir } from "../helpers/fixtures.js";
import { writeMeta } from "../../cli/src/lib/meta-store.js";
import { CONFIG_PATH } from "../../cli/src/lib/config-file.js";
import { checkForSkillUpdates } from "../../cli/src/lib/skill-update-checker.js";

// Helper: mock readConfig to return a known registry URL
function mockConfig(registry: string, checkUpdates = true) {
  vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
    if (String(p) === CONFIG_PATH) {
      return JSON.stringify({
        checkUpdates,
        token: "",
        registry,
        releaseToken: "",
        updateProtocol: "github-release",
      });
    }
    throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
  });
}

// Helper: build a registry response for listVersions
function makeVersionsResponse(versions: string[]): Response {
  return new Response(
    JSON.stringify({
      name: "test/skill",
      versions: versions.map((v) => ({
        version: v,
        description: "",
        author: "test",
        tags: [],
        license: "MIT",
        publishedAt: "2026-01-01T00:00:00Z",
      })),
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

describe("checkForSkillUpdates", () => {
  const { getPath } = useTempDir();

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    process.exitCode = undefined;
  });

  it("AC1: prints update notice when a newer version exists (project-local)", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, ".github", "skills");
    await writeMeta(skillsBase, {
      version: 1,
      skills: {
        bar: { ref: "foo/bar", version: "1.0.0", installedAt: "2026-01-01T00:00:00Z" },
      },
    });

    const originalCwd = process.cwd();
    process.chdir(tmpDir);

    const registry = "http://localhost:19999";
    mockConfig(registry);

    // Override readFile to also serve the meta files from tmpDir
    const origMock = vi.mocked(fs.promises.readFile);
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
      // Pass meta file reads to actual fs
      if (String(p).endsWith(".skillkit-meta.json")) {
        return fs.promises.readFile(p as string, "utf8");
      }
      return origMock(p as string);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(makeVersionsResponse(["1.2.0", "1.0.0"])),
    );

    const stderrChunks: string[] = [];
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    });

    try {
      await checkForSkillUpdates();
    } finally {
      process.chdir(originalCwd);
    }

    const output = stderrChunks.join("");
    expect(output).toContain("Skill updates available");
    expect(output).toContain("foo/bar");
    expect(output).toContain("1.0.0");
    expect(output).toContain("1.2.0");
    expect(output).toContain("--agent copilot");
  });

  it("AC3: no output when all skills are up to date", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, ".github", "skills");
    await writeMeta(skillsBase, {
      version: 1,
      skills: {
        bar: { ref: "foo/bar", version: "1.2.0", installedAt: "2026-01-01T00:00:00Z" },
      },
    });

    const originalCwd = process.cwd();
    process.chdir(tmpDir);

    mockConfig("http://localhost:19999");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(makeVersionsResponse(["1.2.0"])));

    const stderrChunks: string[] = [];
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    });

    try {
      await checkForSkillUpdates();
    } finally {
      process.chdir(originalCwd);
    }

    expect(stderrChunks.join("")).not.toContain("Skill updates available");
  });

  it("AC4: local skills (source=local) are skipped", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, ".github", "skills");
    await writeMeta(skillsBase, {
      version: 1,
      skills: {
        "my-tool": {
          ref: "foo/my-tool",
          version: "0.1.0",
          installedAt: "2026-01-01T00:00:00Z",
          source: "local",
          localPath: "skills.local/my-tool",
        },
      },
    });

    const originalCwd = process.cwd();
    process.chdir(tmpDir);

    mockConfig("http://localhost:19999");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    try {
      await checkForSkillUpdates();
    } finally {
      process.chdir(originalCwd);
    }

    // fetch should never be called because the only skill is local
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("AC5: silent failure when registry is unreachable", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, ".github", "skills");
    await writeMeta(skillsBase, {
      version: 1,
      skills: {
        bar: { ref: "foo/bar", version: "1.0.0", installedAt: "2026-01-01T00:00:00Z" },
      },
    });

    const originalCwd = process.cwd();
    process.chdir(tmpDir);

    mockConfig("http://localhost:19999");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));

    const stderrChunks: string[] = [];
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    });

    let threw = false;
    try {
      await checkForSkillUpdates();
    } catch {
      threw = true;
    } finally {
      process.chdir(originalCwd);
    }

    expect(threw).toBe(false);
    expect(stderrChunks.join("")).not.toContain("Skill updates available");
  });

  it("AC7: skipped when checkUpdates=false", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, ".github", "skills");
    await writeMeta(skillsBase, {
      version: 1,
      skills: {
        bar: { ref: "foo/bar", version: "1.0.0", installedAt: "2026-01-01T00:00:00Z" },
      },
    });

    const originalCwd = process.cwd();
    process.chdir(tmpDir);

    mockConfig("http://localhost:19999", false); // checkUpdates=false
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    try {
      await checkForSkillUpdates();
    } finally {
      process.chdir(originalCwd);
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests to confirm failure**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test -- --reporter=verbose tests/integration/skill-update-checker.test.ts 2>&1 | head -20
```

Expected: import error — `checkForSkillUpdates` does not exist yet.

- [ ] **Step 3: Create `cli/src/lib/skill-update-checker.ts`**

```typescript
import os from "node:os";
import path from "node:path";
import chalk from "chalk";
import { readMeta } from "./meta-store.js";
import { readConfig } from "./config-file.js";
import { isNewerVersion } from "./update-notifier.js";
import { inferInstallArgs } from "./agent-paths.js";
import type { SkillVersion } from "./registry-client.js";

const SKILL_CHECK_TIMEOUT_MS = 3000;

interface CheckableSkill {
  /** Short skill name (key in meta store, e.g. "mcp-builder") */
  name: string;
  /** Full ref, e.g. "anthropics/mcp-builder" */
  ref: string;
  currentVersion: string;
  skillsBase: string;
}

interface SkillUpdate extends CheckableSkill {
  latestVersion: string;
}

/** All base directories that may contain installed skills. */
function getAllInstallLocations(): string[] {
  const cwd = process.cwd();
  return [
    path.join(os.homedir(), ".copilot", "skills"),
    path.join(os.homedir(), ".claude", "skills"),
    path.join(os.homedir(), ".roo", "skills"),
    path.join(cwd, ".github", "skills"),
    path.join(cwd, ".claude", "skills"),
    path.join(cwd, ".roo", "skills"),
  ];
}

/** Read a meta store and return all registry-sourced skills eligible for update checks. */
async function scanLocation(skillsBase: string): Promise<CheckableSkill[]> {
  const store = await readMeta(skillsBase);
  const result: CheckableSkill[] = [];
  for (const [name, entry] of Object.entries(store.skills)) {
    if (entry.source === "local") continue;
    if (!entry.ref.includes("/")) continue;
    result.push({ name, ref: entry.ref, currentVersion: entry.version, skillsBase });
  }
  return result;
}

/** Fetch the latest version string for a skill from the registry. Returns null on any failure. */
async function fetchLatestSkillVersion(
  registry: string,
  author: string,
  name: string,
): Promise<string | null> {
  const url = `${registry}/skills/${encodeURIComponent(author)}/${encodeURIComponent(name)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SKILL_CHECK_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { versions?: SkillVersion[] };
    if (!data.versions?.length) return null;
    // Registry returns versions in semver-descending order.
    return data.versions[0].version;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks all known install locations for skill updates and prints a notice to stderr.
 * Respects the `checkUpdates` config flag. Silently no-ops on any failure.
 */
export async function checkForSkillUpdates(): Promise<void> {
  try {
    const config = await readConfig();
    if (!config.checkUpdates) return;

    // Collect checkable skills from all locations.
    const allCheckable: CheckableSkill[] = [];
    for (const loc of getAllInstallLocations()) {
      const skills = await scanLocation(loc);
      allCheckable.push(...skills);
    }
    if (allCheckable.length === 0) return;

    // Concurrently fetch latest versions from the registry.
    const results = await Promise.allSettled(
      allCheckable.map(async (skill) => {
        const slashIdx = skill.ref.indexOf("/");
        const author = skill.ref.slice(0, slashIdx);
        const name = skill.ref.slice(slashIdx + 1);
        const latest = await fetchLatestSkillVersion(config.registry, author, name);
        return { skill, latest };
      }),
    );

    const updates: SkillUpdate[] = [];
    for (const result of results) {
      if (result.status === "rejected") continue;
      const { skill, latest } = result.value;
      if (latest && isNewerVersion(skill.currentVersion, latest)) {
        updates.push({ ...skill, latestVersion: latest });
      }
    }
    if (updates.length === 0) return;

    // Format aligned output (without chalk escape codes affecting column widths).
    const nameW = Math.max(...updates.map((u) => u.name.length));
    const verColW = Math.max(
      ...updates.map((u) => u.currentVersion.length + 3 + u.latestVersion.length),
    ); // " → " = 3 chars

    let output = `\n${chalk.yellow("⚡ Skill updates available!")}\n`;
    for (const u of updates) {
      const rawVerStr = `${u.currentVersion} → ${u.latestVersion}`;
      const coloredVerStr = `${chalk.dim(u.currentVersion)} → ${chalk.cyan(u.latestVersion)}`;
      const verPad = " ".repeat(Math.max(0, verColW - rawVerStr.length));
      const args = inferInstallArgs(u.skillsBase);
      const cmd = chalk.bold(`skillkit download ${u.ref} ${args}`);
      output += `  ${u.name.padEnd(nameW)}  ${coloredVerStr}${verPad}  ${cmd}\n`;
    }
    output += "\n";
    process.stderr.write(output);
  } catch {
    // Never let skill update checks crash the CLI.
  }
}
```

- [ ] **Step 4: Fix test mocking strategy**

The tests in Step 1 used a two-layer `readFile` mock approach that won't work well because `mockConfig` replaces all `readFile` calls. Replace the AC1 test with a simpler approach that uses `vi.stubGlobal("fetch", ...)` and writes the meta file to a temp dir, then uses the real `fs.promises.readFile`:

Update the AC1 test in `tests/integration/skill-update-checker.test.ts` to not mock `fs.promises.readFile` for meta files — instead use `writeMeta` to write the real files and only mock `readFile` for the config file:

```typescript
  it("AC1: prints update notice when a newer version exists (project-local)", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, ".github", "skills");
    await writeMeta(skillsBase, {
      version: 1,
      skills: {
        bar: { ref: "foo/bar", version: "1.0.0", installedAt: "2026-01-01T00:00:00Z" },
      },
    });

    const originalCwd = process.cwd();
    process.chdir(tmpDir);

    const registry = "http://localhost:19999";
    // Only mock the config file read; all other reads (meta files) go to real fs
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p, ...args) => {
      if (String(p) === CONFIG_PATH) {
        return JSON.stringify({
          checkUpdates: true,
          token: "",
          registry,
          releaseToken: "",
          updateProtocol: "github-release",
        });
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (fs.promises.readFile as any).wrappedMethod
        ? (fs.promises.readFile as any).wrappedMethod(p, ...args)
        : fs.readFileSync(p as string, ...(args as [any]));
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(makeVersionsResponse(["1.2.0", "1.0.0"])),
    );

    const stderrChunks: string[] = [];
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    });

    try {
      await checkForSkillUpdates();
    } finally {
      process.chdir(originalCwd);
    }

    const output = stderrChunks.join("");
    expect(output).toContain("Skill updates available");
    expect(output).toContain("foo/bar");
    expect(output).toContain("1.0.0");
    expect(output).toContain("1.2.0");
    expect(output).toContain("--agent copilot");
  });
```

Actually this mock strategy is overly complex. Use a cleaner approach: mock the entire `readConfig` module instead of `fs.promises.readFile`, and let meta file reads use the real fs. Replace the `mockConfig` helper:

```typescript
import * as configFile from "../../cli/src/lib/config-file.js";

function mockConfig(registry: string, checkUpdates = true) {
  vi.spyOn(configFile, "readConfig").mockResolvedValue({
    checkUpdates,
    token: "",
    registry,
    releaseToken: "",
    updateProtocol: "github-release",
    env: {},
  });
}
```

And remove the `import fs` / `import { CONFIG_PATH }` from this section since they're no longer needed for config mocking. Update all tests to remove the `fs.promises.readFile` mock layers — they now all just use `mockConfig(registry)`.

- [ ] **Step 5: Run tests to confirm all pass**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test -- --reporter=verbose tests/integration/skill-update-checker.test.ts 2>&1 | grep -E "✓|✗|PASS|FAIL|Error"
```

Expected: all tests in `inferInstallArgs` and `checkForSkillUpdates` blocks pass.

- [ ] **Step 6: Commit**

```bash
git add cli/src/lib/skill-update-checker.ts tests/integration/skill-update-checker.test.ts
git commit -m "feat: add skill-update-checker module with concurrent registry checks

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 3: Add AC2 and AC6 tests (global path + multi-location)

**Files:**
- Test: `tests/integration/skill-update-checker.test.ts`

These two scenarios require the global install paths (`~/.copilot/skills`), which we can't easily chdir into. Instead we verify the `inferInstallArgs` output for global paths (already covered in Task 1) and test multi-location via two project-local paths pointing at different agent dirs within the same temp project.

- [ ] **Step 1: Add AC2 (global path → --global --agent copilot) test**

Append to the `checkForSkillUpdates` describe block:

```typescript
  it("AC2: global install path produces --global --agent in update command", async () => {
    // We verify the output string contains the right flags by directly calling
    // inferInstallArgs for the global copilot path (integration of both modules).
    // The checkForSkillUpdates scanning of global paths is tested indirectly —
    // the global meta files don't exist in CI so they return empty stores (silent skip).
    const globalCopilotPath = path.join(os.homedir(), ".copilot", "skills");
    const args = inferInstallArgs(globalCopilotPath);
    expect(args).toBe("--global --agent copilot");
  });

  it("AC6: multiple install locations produce separate update lines", async () => {
    const tmpDir = getPath();

    // Skill installed in both .github/skills (copilot) and .claude/skills
    const copilotBase = path.join(tmpDir, ".github", "skills");
    const claudeBase = path.join(tmpDir, ".claude", "skills");
    await writeMeta(copilotBase, {
      version: 1,
      skills: {
        bar: { ref: "foo/bar", version: "1.0.0", installedAt: "2026-01-01T00:00:00Z" },
      },
    });
    await writeMeta(claudeBase, {
      version: 1,
      skills: {
        bar: { ref: "foo/bar", version: "1.0.0", installedAt: "2026-01-01T00:00:00Z" },
      },
    });

    const originalCwd = process.cwd();
    process.chdir(tmpDir);

    mockConfig("http://localhost:19999");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(makeVersionsResponse(["2.0.0", "1.0.0"])),
    );

    const stderrChunks: string[] = [];
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    });

    try {
      await checkForSkillUpdates();
    } finally {
      process.chdir(originalCwd);
    }

    const output = stderrChunks.join("");
    expect(output).toContain("--agent copilot");
    expect(output).toContain("--agent claude");
    // Two update lines for the same skill in two locations
    const matches = output.match(/skillkit download foo\/bar/g);
    expect(matches).toHaveLength(2);
  });
```

- [ ] **Step 2: Run tests**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test -- --reporter=verbose tests/integration/skill-update-checker.test.ts 2>&1 | grep -E "✓|✗|PASS|FAIL"
```

Expected: all tests pass.

- [ ] **Step 3: Commit**

```bash
git add tests/integration/skill-update-checker.test.ts
git commit -m "test: add AC2 and AC6 scenarios for skill update checker

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 4: Wire into `index.ts`

**Files:**
- Modify: `cli/src/index.ts`

- [ ] **Step 1: Write a failing integration smoke-test**

Add one more test to `tests/integration/skill-update-checker.test.ts` that verifies both CLI and skill checks run concurrently (we can verify via timing or just verify both functions are called when combined — a simple behavioural check is sufficient):

```typescript
  it("checkForSkillUpdates does not throw when no locations have meta files", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir); // empty dir — no .skillkit-meta.json anywhere

    mockConfig("http://localhost:19999");
    vi.stubGlobal("fetch", vi.fn());

    let threw = false;
    try {
      await checkForSkillUpdates();
    } catch {
      threw = true;
    } finally {
      process.chdir(originalCwd);
    }

    expect(threw).toBe(false);
  });
```

- [ ] **Step 2: Run test to confirm pass**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test -- --reporter=verbose tests/integration/skill-update-checker.test.ts 2>&1 | grep -E "✓|✗|PASS|FAIL"
```

Expected: passes (empty dir = no meta files = early return).

- [ ] **Step 3: Wire into `index.ts`**

In `cli/src/index.ts`, update the `parseAsync` handler:

```typescript
import { checkForUpdates } from "./lib/update-notifier.js";
import { checkForSkillUpdates } from "./lib/skill-update-checker.js";
```

Change the final `.then()` block from:
```typescript
program.parseAsync(process.argv).then(() => {
  const subcommand = process.argv[2];
  if (subcommand === "config") return;
  return checkForUpdates();
});
```

To:
```typescript
program.parseAsync(process.argv).then(() => {
  const subcommand = process.argv[2];
  if (subcommand === "config") return;
  return Promise.all([checkForUpdates(), checkForSkillUpdates()]);
});
```

- [ ] **Step 4: Build to check for TypeScript errors**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm lint 2>&1 | head -30
```

Expected: no type errors.

- [ ] **Step 5: Run full test suite**

```bash
cd /home/wang_hongqi/workspaces/zlink-cloudtech/agent-skills
pnpm test 2>&1 | tail -20
```

Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add cli/src/index.ts cli/src/lib/skill-update-checker.ts
git commit -m "feat: run skill update check concurrently with CLI update check on command completion

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Self-Review Checklist

- [x] FR-SK01 (scan 6 locations) → `getAllInstallLocations()` in Task 2 Step 3
- [x] FR-SK02 (skip local, skip bad refs) → `scanLocation()` filter in Task 2 Step 3
- [x] FR-SK03 (concurrent, 3s timeout) → `Promise.allSettled` + `AbortController` in Task 2 Step 3
- [x] FR-SK04 (path → flags mapping) → `inferInstallArgs()` in Task 1 Step 3
- [x] FR-SK05 (output format, chalk.bold cmd) → output formatting in Task 2 Step 3
- [x] Non-functional: parallel with CLI check → Task 4 Step 3
- [x] Non-functional: silent failure → outer try/catch in `checkForSkillUpdates`
- [x] `checkUpdates=false` respected → guard at top of `checkForSkillUpdates`
- [x] AC1 (local project update) → Task 2 Step 1
- [x] AC2 (global path) → Task 3 Step 1
- [x] AC3 (no updates = no output) → Task 2 Step 1
- [x] AC4 (local skill skipped) → Task 2 Step 1
- [x] AC5 (registry down = silent) → Task 2 Step 1
- [x] AC6 (multi-location = multi-line) → Task 3 Step 1
- [x] AC7 (config skip) → Task 2 Step 1 (checkUpdates=false test)

**Type consistency check:**
- `CheckableSkill` defined in Task 2, extended to `SkillUpdate` — consistent throughout
- `inferInstallArgs(skillsBase: string): string` — used in Task 2 Step 3 as `inferInstallArgs(u.skillsBase)` — ✅
- `isNewerVersion(current, latest)` from `update-notifier.ts` — signature matches usage — ✅
- `readConfig()` returns `Required<CliConfig>` which includes `registry: string` — used as `config.registry` — ✅
