import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerUpdate } from "../../cli/src/commands/update.js";
import { readMeta, writeMeta } from "../../cli/src/lib/meta-store.js";
import { runUpdateSelect } from "../../cli/src/lib/interactive-flow.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import { StorageService } from "../../backend/src/services/storage.js";
import { packSkill } from "../../cli/src/lib/packager.js";
import type { SkillManifest } from "../../backend/src/types/skill.js";

// Replace the interactive prompt so no TTY or keystrokes are needed.
vi.mock("../../cli/src/lib/interactive-flow.js", () => ({
  runUpdateSelect: vi.fn(),
}));

/** Ref used by the fixture skill registered as anthropics/mock-skill. */
const REF_PRIMARY = "anthropics/mock-skill";
/** Second registry skill, kept under a different name so install dirs do not collide. */
const REF_SECONDARY = "otherorg/other-skill";

describe("skillkit update", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let storageDir: string;
  let envBackup: NodeJS.ProcessEnv;
  let originalIsTTY: boolean | undefined;

  const stdin = process.stdin as unknown as { isTTY?: boolean };

  function setIsTTY(value: boolean): void {
    Object.defineProperty(stdin, "isTTY", { value, configurable: true, writable: true });
  }

  beforeEach(async () => {
    envBackup = { ...process.env };
    originalIsTTY = stdin.isTTY;
    setIsTTY(false);

    const tmpDir = getPath();
    storageDir = path.join(tmpDir, "storage");

    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, "skill.json"), "utf8"),
    ) as SkillManifest;

    const primary = { ...rawManifest, organization: "anthropics", author: "anthropics" };
    const secondary = {
      ...rawManifest,
      name: "other-skill",
      organization: "otherorg",
      author: "otherorg",
    };
    for (const manifest of [primary, secondary]) {
      await storage.saveSkill({ ...manifest, version: "1.0.0" }, tarball);
      await storage.saveSkill({ ...manifest, version: "2.0.0" }, tarball);
    }
    await fs.promises.unlink(tarball);

    process.env.SKILLREG_STORAGE_DIR = storageDir;
    process.env.SKILLREG_TOKEN = "test-token";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = "test-token";

    vi.mocked(runUpdateSelect).mockReset();
  });

  afterEach(async () => {
    await server?.close();
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    Object.defineProperty(stdin, "isTTY", {
      value: originalIsTTY,
      configurable: true,
      writable: true,
    });
    process.exitCode = undefined;
  });

  /** Write a meta entry plus an "old" SKILL.md that an update must replace. */
  async function seedSkill(
    skillsBase: string,
    metaKey: string,
    ref: string,
    version: string,
  ): Promise<void> {
    await writeMeta(skillsBase, {
      version: 1,
      skills: {
        [metaKey]: { ref, version, installedAt: "2026-01-01T00:00:00.000Z" },
      },
    });
    const installDir = path.join(skillsBase, metaKey);
    await fs.promises.mkdir(installDir, { recursive: true });
    await fs.promises.writeFile(path.join(installDir, "SKILL.md"), "stale contents\n", "utf8");
  }

  async function runUpdate(args: string[]): Promise<{ stdout: string; stderr: string }> {
    let stdout = "";
    let stderr = "";
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      stdout += String(chunk);
      return true;
    });
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderr += String(chunk);
      return true;
    });
    const program = new Command().exitOverride();
    registerUpdate(program);
    try {
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }
    return { stdout, stderr };
  }

  it("AC1: --yes updates every skill that has a newer version", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, "skills");
    await seedSkill(skillsBase, "mock-skill", REF_PRIMARY, "1.0.0");

    const { stdout, stderr } = await runUpdate(["update", "--yes", "--output", skillsBase]);

    expect(process.exitCode, stderr).toBeUndefined();
    const store = await readMeta(skillsBase);
    expect(store.skills["mock-skill"].version).toBe("2.0.0");
    const manifest = await fs.promises.readFile(
      path.join(skillsBase, "mock-skill", "SKILL.md"),
      "utf8",
    );
    expect(manifest).toContain("Mock skill for integration testing");
    expect(manifest).not.toContain("stale contents");
    expect(stdout).toContain("✓ Updated mock-skill 1.0.0 → 2.0.0");
    expect(process.exitCode).toBeUndefined();
  });

  it("AC2: reports up to date skills and changes nothing", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, "skills");
    await seedSkill(skillsBase, "mock-skill", REF_PRIMARY, "2.0.0");

    const { stdout } = await runUpdate(["update", "--yes", "--output", skillsBase]);

    expect(stdout).toContain("All installed skills are up to date.");
    expect(stdout).not.toContain("✓ Updated");
    const store = await readMeta(skillsBase);
    expect(store.skills["mock-skill"].installedAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("AC3: interactive mode applies every update when the default selection is kept", async () => {
    setIsTTY(true);
    vi.mocked(runUpdateSelect).mockImplementation(async (updates) => updates);

    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, "skills");
    await seedSkill(skillsBase, "mock-skill", REF_PRIMARY, "1.0.0");

    await runUpdate(["update", "--output", skillsBase]);

    expect(vi.mocked(runUpdateSelect)).toHaveBeenCalledOnce();
    const store = await readMeta(skillsBase);
    expect(store.skills["mock-skill"].version).toBe("2.0.0");
  });

  it("AC4: interactive mode updates only the skills the user kept selected", async () => {
    setIsTTY(true);
    vi.mocked(runUpdateSelect).mockImplementation(async (updates) =>
      updates.filter((update) => update.name === "mock-skill"),
    );

    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, "skills");
    await seedSkill(skillsBase, "mock-skill", REF_PRIMARY, "1.0.0");
    const secondStore = await readMeta(skillsBase);
    secondStore.skills["other-skill"] = {
      ref: REF_SECONDARY,
      version: "1.0.0",
      installedAt: "2026-01-01T00:00:00.000Z",
    };
    await writeMeta(skillsBase, secondStore);

    await runUpdate(["update", "--output", skillsBase]);

    const store = await readMeta(skillsBase);
    expect(store.skills["mock-skill"].version).toBe("2.0.0");
    expect(store.skills["other-skill"].version).toBe("1.0.0");
  });

  it("AC5: confirming with nothing selected updates nothing", async () => {
    setIsTTY(true);
    vi.mocked(runUpdateSelect).mockResolvedValue([]);

    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, "skills");
    await seedSkill(skillsBase, "mock-skill", REF_PRIMARY, "1.0.0");

    const { stdout } = await runUpdate(["update", "--output", skillsBase]);

    expect(stdout).toContain("No skills selected");
    const store = await readMeta(skillsBase);
    expect(store.skills["mock-skill"].version).toBe("1.0.0");
    expect(process.exitCode).toBeUndefined();
  });

  it("AC6: fails with guidance when there is no TTY and --yes was not passed", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, "skills");
    await seedSkill(skillsBase, "mock-skill", REF_PRIMARY, "1.0.0");

    const { stderr } = await runUpdate(["update", "--output", skillsBase]);

    expect(stderr).toContain("--yes");
    expect(stderr).toContain("--check");
    expect(process.exitCode).toBe(1);
    const store = await readMeta(skillsBase);
    expect(store.skills["mock-skill"].version).toBe("1.0.0");
  });

  it("AC7: --check lists updates without installing them", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, "skills");
    await seedSkill(skillsBase, "mock-skill", REF_PRIMARY, "1.0.0");

    const { stdout } = await runUpdate(["update", "--check", "--output", skillsBase]);

    expect(stdout).toContain("1 skill update(s) available");
    expect(stdout).toContain("1.0.0 → 2.0.0");
    expect(stdout).toContain("Re-run without --check");
    const store = await readMeta(skillsBase);
    expect(store.skills["mock-skill"].version).toBe("1.0.0");
  });

  it("AC8: local-source skills are not offered for update", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, "skills");
    await writeMeta(skillsBase, {
      version: 1,
      skills: {
        "my-tool": {
          ref: "my-tool",
          version: "0.1.0",
          installedAt: "2026-01-01T00:00:00.000Z",
          source: "local",
          localPath: "skills.local/my-tool",
        },
      },
    });

    const { stdout } = await runUpdate(["update", "--yes", "--output", skillsBase]);

    expect(stdout).toContain("No skills installed.");
  });

  it("AC9: scans every project-local agent path when no scope is given", async () => {
    const tmpDir = getPath();
    const projectDir = path.join(tmpDir, "project");
    const homeDir = path.join(tmpDir, "home");
    await fs.promises.mkdir(projectDir, { recursive: true });
    await fs.promises.mkdir(homeDir, { recursive: true });

    const copilotBase = path.join(projectDir, ".github", "skills");
    const dshBase = path.join(projectDir, ".agents", "skills");
    await seedSkill(copilotBase, "mock-skill", REF_PRIMARY, "1.0.0");
    await seedSkill(dshBase, "mock-skill", REF_PRIMARY, "1.0.0");

    const originalCwd = process.cwd();
    process.env.HOME = homeDir;
    process.env.DSH_HOME = path.join(homeDir, ".dsh");
    process.chdir(projectDir);
    try {
      const { stdout } = await runUpdate(["update", "--yes"]);
      expect(stdout).toContain("✓ Updated mock-skill 1.0.0 → 2.0.0");
    } finally {
      process.chdir(originalCwd);
    }

    expect((await readMeta(copilotBase)).skills["mock-skill"].version).toBe("2.0.0");
    expect((await readMeta(dshBase)).skills["mock-skill"].version).toBe("2.0.0");
  });

  it("AC13: --agent limits the scan to one agent path", async () => {
    const tmpDir = getPath();
    const projectDir = path.join(tmpDir, "project");
    const homeDir = path.join(tmpDir, "home");
    await fs.promises.mkdir(projectDir, { recursive: true });
    await fs.promises.mkdir(homeDir, { recursive: true });

    const copilotBase = path.join(projectDir, ".github", "skills");
    const claudeBase = path.join(projectDir, ".claude", "skills");
    await seedSkill(copilotBase, "mock-skill", REF_PRIMARY, "1.0.0");
    await seedSkill(claudeBase, "mock-skill", REF_PRIMARY, "1.0.0");

    const originalCwd = process.cwd();
    process.env.HOME = homeDir;
    process.env.DSH_HOME = path.join(homeDir, ".dsh");
    process.chdir(projectDir);
    try {
      await runUpdate(["update", "--yes", "--agent", "copilot"]);
    } finally {
      process.chdir(originalCwd);
    }

    expect((await readMeta(copilotBase)).skills["mock-skill"].version).toBe("2.0.0");
    expect((await readMeta(claudeBase)).skills["mock-skill"].version).toBe("1.0.0");
  });

  it("AC14: rejects an unknown --agent value", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, "skills");
    await seedSkill(skillsBase, "mock-skill", REF_PRIMARY, "1.0.0");

    const { stderr } = await runUpdate(["update", "--yes", "--agent", "nope"]);

    expect(stderr).toContain('unknown agent "nope"');
    expect(process.exitCode).toBe(1);
  });

  it("AC10: a failed download does not stop the remaining updates", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, "skills");
    await seedSkill(skillsBase, "mock-skill", REF_PRIMARY, "1.0.0");
    const store = await readMeta(skillsBase);
    store.skills["other-skill"] = {
      ref: REF_SECONDARY,
      version: "1.0.0",
      installedAt: "2026-01-01T00:00:00.000Z",
    };
    await writeMeta(skillsBase, store);

    // Remove the 2.0.0 tarball so that download fails for this skill only.
    await fs.promises.rm(path.join(storageDir, "otherorg", "other-skill", "2.0.0", "skill.tgz"), {
      force: true,
    });

    const { stdout } = await runUpdate(["update", "--yes", "--output", skillsBase]);

    expect(stdout).toContain("✓ Updated mock-skill 1.0.0 → 2.0.0");
    expect(stdout).toContain("✗ Failed  other-skill");
    expect(process.exitCode).toBe(1);
    const after = await readMeta(skillsBase);
    expect(after.skills["mock-skill"].version).toBe("2.0.0");
    expect(after.skills["other-skill"].version).toBe("1.0.0");
  });

  it("AC11: --output-format json reports updates, applied and failed skills", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, "skills");
    await seedSkill(skillsBase, "mock-skill", REF_PRIMARY, "1.0.0");

    const { stdout } = await runUpdate([
      "update",
      "--yes",
      "--output",
      skillsBase,
      "--output-format",
      "json",
    ]);

    const doc = JSON.parse(stdout) as {
      success: boolean;
      command: string;
      data: {
        checked: number;
        updates: Array<{ name: string; latestVersion: string }>;
        applied: Array<{ name: string; to: string; path: string }>;
        failed: unknown[];
      };
    };
    expect(doc.success).toBe(true);
    expect(doc.command).toBe("update");
    expect(doc.data.checked).toBe(1);
    expect(doc.data.updates[0]).toMatchObject({ name: "mock-skill", latestVersion: "2.0.0" });
    expect(doc.data.applied[0]).toMatchObject({
      name: "mock-skill",
      to: "2.0.0",
      path: path.join(skillsBase, "mock-skill"),
    });
    expect(doc.data.failed).toEqual([]);
  });

  it("AC12: the selection list checks every update by default", async () => {
    const actual = await vi.importActual<typeof import("../../cli/src/lib/interactive-flow.js")>(
      "../../cli/src/lib/interactive-flow.js",
    );
    const choices = actual.buildUpdateChoices([
      {
        name: "mock-skill",
        ref: REF_PRIMARY,
        author: "anthropics",
        skillName: "mock-skill",
        currentVersion: "1.0.0",
        latestVersion: "2.0.0",
        skillsBase: path.join(os.tmpdir(), "skills"),
        agent: "copilot",
      },
    ]);

    expect(choices).toHaveLength(1);
    expect(choices[0].checked).toBe(true);
    expect(choices[0].name).toContain("1.0.0 → 2.0.0");
  });
});
