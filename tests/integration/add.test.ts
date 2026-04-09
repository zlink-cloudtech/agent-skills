import path from "node:path";
import fs from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerAdd } from "../../cli/src/commands/add.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import { StorageService } from "../../backend/src/services/storage.js";
import { packSkill } from "../../cli/src/lib/packager.js";
import { readMeta } from "../../cli/src/lib/meta-store.js";
import type { SkillManifest } from "../../backend/src/types/skill.js";

/**
 * skillkit add — auto-install behaviour
 * Acceptance Criteria:
 *   AC1: adds entry to .skillkit.yaml AND installs skill locally
 *   AC2: skips install (with notice) when skill is already installed at same version
 *   AC3: skill is still installed when ref was already listed in .skillkit.yaml
 *   AC4: warning printed and exit code 1 when registry lookup fails
 */
describe("skillkit add (auto-install)", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");

    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, "skill.json"), "utf8"),
    ) as SkillManifest;

    await storage.saveSkill(
      { ...rawManifest, name: "anthropics/mock-skill", version: "1.0.0" },
      tarball,
    );
    await storage.saveSkill(
      { ...rawManifest, name: "anthropics/mock-skill", version: "2.0.0" },
      tarball,
    );
    await fs.promises.unlink(tarball);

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

  async function runAdd(args: string[]): Promise<{ stdout: string; stderr: string }> {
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
    registerAdd(program);
    try {
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }
    return { stdout, stderr };
  }

  it("AC1: adds entry to .skillkit.yaml and installs skill locally", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      const { stdout } = await runAdd(["add", "anthropics/mock-skill@1.0.0", "--agent", "copilot"]);
      expect(stdout).toMatch(/Added.*\.skillkit\.yaml/);
      expect(stdout).toMatch(/Installed.*@1\.0\.0/);
    } finally {
      process.chdir(originalCwd);
    }

    // .skillkit.yaml must contain the entry
    const yamlContent = await fs.promises.readFile(path.join(tmpDir, ".skillkit.yaml"), "utf8");
    expect(yamlContent).toContain("anthropics/mock-skill@1.0.0");

    // Skill must be installed on disk
    const installDir = path.join(tmpDir, ".github", "skills", "mock-skill");
    await expect(fs.promises.access(installDir)).resolves.toBeUndefined();

    // skill.json must NOT be extracted into the install dir
    await expect(fs.promises.access(path.join(installDir, "skill.json"))).rejects.toThrow();

    // Meta store must be updated
    const skillsBase = path.join(tmpDir, ".github", "skills");
    const meta = await readMeta(skillsBase);
    expect(meta.skills["mock-skill"]).toBeDefined();
    expect(meta.skills["mock-skill"].version).toBe("1.0.0");
    expect(process.exitCode).toBeUndefined();
  });

  it("AC2: prints 'already installed' notice and skips download when same version present", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      // First add — installs from registry
      await runAdd(["add", "anthropics/mock-skill@1.0.0", "--agent", "copilot"]);
      process.exitCode = undefined;

      // Second add of same ref — skill is already installed
      const { stdout } = await runAdd(["add", "anthropics/mock-skill@1.0.0", "--agent", "copilot"]);
      expect(stdout).toMatch(/already installed/i);
      expect(stdout).not.toMatch(/Installed.*@1\.0\.0/);
    } finally {
      process.chdir(originalCwd);
    }
    expect(process.exitCode).toBeUndefined();
  });

  it("AC3: installs skill even when ref was already listed in .skillkit.yaml", async () => {
    const tmpDir = getPath();
    // Pre-populate .skillkit.yaml but without installing locally
    await fs.promises.writeFile(
      path.join(tmpDir, ".skillkit.yaml"),
      "agent: copilot\nskills:\n  - anthropics/mock-skill@1.0.0\n",
    );
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      const { stdout } = await runAdd(["add", "anthropics/mock-skill@1.0.0"]);
      // YAML entry is unchanged — "already listed" message
      expect(stdout).toMatch(/already listed/i);
      // But skill should still be installed
      expect(stdout).toMatch(/Installed.*@1\.0\.0/);
    } finally {
      process.chdir(originalCwd);
    }

    const installDir = path.join(tmpDir, ".github", "skills", "mock-skill");
    await expect(fs.promises.access(installDir)).resolves.toBeUndefined();
    expect(process.exitCode).toBeUndefined();
  });

  it("AC4: warns and sets exit code 1 when the skill is not found in registry", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      const { stderr } = await runAdd(["add", "anthropics/nonexistent@1.0.0"]);
      expect(stderr).toMatch(/Warning:.*could not install/i);
    } finally {
      process.chdir(originalCwd);
    }
    expect(process.exitCode).toBe(1);
  });

  it("resolves and installs latest version when no version is specified", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      const { stdout, stderr } = await runAdd(["add", "anthropics/mock-skill"]);
      // Should resolve to highest semver (2.0.0)
      expect(stderr, `install failed: ${stderr}`).toBe("");
      expect(stdout).toMatch(/Installed.*@2\.0\.0/);
    } finally {
      process.chdir(originalCwd);
    }
    expect(process.exitCode).toBeUndefined();
  });
});

describe("skillkit add — local: ref support (T025)", () => {
  const { getPath } = useTempDir();
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(() => {
    envBackup = { ...process.env };
    // Use unreachable registry — local: refs must NOT hit the network
    process.env.SKILLKIT_REGISTRY = "http://localhost:1";
  });

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
  });

  async function runAdd(args: string[], cwd?: string): Promise<{ stdout: string; stderr: string }> {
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
    const originalCwd = process.cwd();
    if (cwd) process.chdir(cwd);
    try {
      const program = new Command().exitOverride();
      registerAdd(program);
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
      if (cwd) process.chdir(originalCwd);
    }
    return { stdout, stderr };
  }

  async function setupLocalSkill(tmpDir: string, name: string): Promise<void> {
    const skillDir = path.join(tmpDir, "skills.local", name);
    await fs.promises.mkdir(skillDir, { recursive: true });
    await fs.promises.writeFile(
      path.join(skillDir, "skill.json"),
      JSON.stringify({
        name,
        version: "1.0.0",
        description: `Local ${name} skill`,
        author: "local",
        tags: [],
        license: "MIT",
      }),
    );
    await fs.promises.writeFile(path.join(skillDir, "SKILL.md"), `# ${name}\n`);
  }

  it("T025-AC1: local:my-tool adds to .skillkit.yaml and installs from skills.local/", async () => {
    const tmpDir = getPath();
    await setupLocalSkill(tmpDir, "my-tool");

    const { stdout } = await runAdd(["add", "local:my-tool"], tmpDir);

    // Should succeed with no error
    expect(stdout).toMatch(/Added.*local:my-tool/i);
    expect(stdout).toMatch(/my-tool/);

    // .skillkit.yaml must contain the local: entry
    const yamlContent = await fs.promises.readFile(path.join(tmpDir, ".skillkit.yaml"), "utf8");
    expect(yamlContent).toContain("local:my-tool");

    // Skill files must be installed
    const installDir = path.join(tmpDir, ".github", "skills", "my-tool");
    const skillMdExists = await fs.promises
      .access(path.join(installDir, "SKILL.md"))
      .then(() => true)
      .catch(() => false);
    expect(skillMdExists).toBe(true);

    // skill.json NOT in install path (FR-007)
    const skillJsonExists = await fs.promises
      .access(path.join(installDir, "skill.json"))
      .then(() => true)
      .catch(() => false);
    expect(skillJsonExists).toBe(false);

    expect(process.exitCode).toBeUndefined();
  });

  it("T025-AC2: local:my-tool already listed → idempotent (no duplicate entry)", async () => {
    const tmpDir = getPath();
    await setupLocalSkill(tmpDir, "my-tool");

    // First add
    await runAdd(["add", "local:my-tool"], tmpDir);
    process.exitCode = undefined;

    // Second add — should be idempotent
    const { stdout } = await runAdd(["add", "local:my-tool"], tmpDir);
    expect(stdout).toMatch(/already listed/i);

    // Only one entry in yaml
    const yamlContent = await fs.promises.readFile(path.join(tmpDir, ".skillkit.yaml"), "utf8");
    const occurrences = (yamlContent.match(/local:my-tool/g) ?? []).length;
    expect(occurrences).toBe(1);

    expect(process.exitCode).toBeUndefined();
  });

  it("T025-AC3: missing skills.local/<name>/ → non-zero exit + error message", async () => {
    const tmpDir = getPath();
    // skills.local/missing-skill does NOT exist

    const { stderr } = await runAdd(["add", "local:missing-skill"], tmpDir);

    expect(process.exitCode).toBe(1);
    expect(stderr).toMatch(/missing-skill/);
    expect(stderr).toMatch(/not found|no such/i);
  });
});
