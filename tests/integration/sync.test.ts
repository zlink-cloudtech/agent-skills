import path from "node:path";
import fs from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerSync } from "../../cli/src/commands/sync.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import { StorageService } from "../../backend/src/services/storage.js";
import { packSkill } from "../../cli/src/lib/packager.js";
import type { SkillManifest } from "../../backend/src/types/skill.js";

/**
 * User Story 6 — Batch install skills from config file
 * Acceptance Criteria: spec-init.md User Story 6 (AC 1–8)
 */
describe("skillkit sync", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");

    // Seed the storage with two different skills at multiple versions
    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, "skill.json"), "utf8"),
    ) as SkillManifest;

    // anthropics/skill-a at 1.0.0 and 2.0.0 (for version pinning / latest tests)
    await storage.saveSkill(
      { ...rawManifest, name: "anthropics/skill-a", version: "1.0.0" },
      tarball,
    );
    await storage.saveSkill(
      { ...rawManifest, name: "anthropics/skill-a", version: "2.0.0" },
      tarball,
    );
    // anthropics/skill-b at 1.0.0 (for multi-skill install test)
    await storage.saveSkill(
      { ...rawManifest, name: "anthropics/skill-b", version: "1.0.0" },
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

  async function runSync(args: string[]): Promise<void> {
    const program = new Command().exitOverride();
    registerSync(program);
    await program.parseAsync(["node", "skillkit", ...args]);
  }

  it("AC1: installs all skills listed in .skillkit.yaml", async () => {
    const tmpDir = getPath();
    await fs.promises.writeFile(
      path.join(tmpDir, ".skillkit.yaml"),
      "agent: copilot\nskills:\n  - anthropics/skill-a@1.0.0\n  - anthropics/skill-b@1.0.0\n",
    );
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runSync(["sync"]);
    } finally {
      process.chdir(originalCwd);
    }
    expect(process.exitCode).toBeUndefined();
    const skillsBase = path.join(tmpDir, ".github", "skills");
    await expect(fs.promises.access(path.join(skillsBase, "skill-a"))).resolves.toBeUndefined();
    await expect(fs.promises.access(path.join(skillsBase, "skill-b"))).resolves.toBeUndefined();
    // meta store must be written and skill.json must NOT be in install dirs
    await expect(
      fs.promises.access(path.join(skillsBase, ".skillkit-meta.json")),
    ).resolves.toBeUndefined();
    await expect(
      fs.promises.access(path.join(skillsBase, "skill-a", "skill.json")),
    ).rejects.toThrow();
  });

  it("AC2: respects top-level agent field when no per-skill agent is set", async () => {
    const tmpDir = getPath();
    await fs.promises.writeFile(
      path.join(tmpDir, ".skillkit.yaml"),
      "agent: claude\nskills:\n  - anthropics/skill-a@1.0.0\n",
    );
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runSync(["sync"]);
    } finally {
      process.chdir(originalCwd);
    }
    expect(process.exitCode).toBeUndefined();
    await expect(
      fs.promises.access(path.join(tmpDir, ".claude", "skills", "skill-a")),
    ).resolves.toBeUndefined();
    await expect(
      fs.promises.access(path.join(tmpDir, ".claude", "skills", ".skillkit-meta.json")),
    ).resolves.toBeUndefined();
  });

  it("AC3: uses pinned version when version is specified in config", async () => {
    const tmpDir = getPath();
    await fs.promises.writeFile(
      path.join(tmpDir, ".skillkit.yaml"),
      "agent: copilot\nskills:\n  - anthropics/skill-a@1.0.0\n",
    );
    let stdoutOutput = "";
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      stdoutOutput += String(chunk);
      return true;
    });
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runSync(["sync"]);
    } finally {
      stdoutSpy.mockRestore();
      process.chdir(originalCwd);
    }
    expect(process.exitCode).toBeUndefined();
    expect(stdoutOutput).toMatch(/@1\.0\.0/);
  });

  it("AC4: resolves latest semver version when version is omitted", async () => {
    const tmpDir = getPath();
    await fs.promises.writeFile(
      path.join(tmpDir, ".skillkit.yaml"),
      "agent: copilot\nskills:\n  - anthropics/skill-a\n",
    );
    let stdoutOutput = "";
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      stdoutOutput += String(chunk);
      return true;
    });
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runSync(["sync"]);
    } finally {
      stdoutSpy.mockRestore();
      process.chdir(originalCwd);
    }
    expect(process.exitCode).toBeUndefined();
    // Should resolve to 2.0.0 (highest semver)
    expect(stdoutOutput).toMatch(/@2\.0\.0/);
  });

  it("AC5: --config flag uses the specified file instead of .skillkit.yaml", async () => {
    const tmpDir = getPath();
    const customConfig = path.join(tmpDir, "team-skills.yaml");
    await fs.promises.writeFile(
      customConfig,
      "agent: copilot\nskills:\n  - anthropics/skill-a@1.0.0\n",
    );
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runSync(["sync", "--config", customConfig]);
    } finally {
      process.chdir(originalCwd);
    }
    expect(process.exitCode).toBeUndefined();
    await expect(
      fs.promises.access(path.join(tmpDir, ".github", "skills", "skill-a")),
    ).resolves.toBeUndefined();
  });

  it("AC6: continues after partial failure, prints summary, exits with code 1", async () => {
    const tmpDir = getPath();
    await fs.promises.writeFile(
      path.join(tmpDir, ".skillkit.yaml"),
      "agent: copilot\nskills:\n  - anthropics/skill-a@1.0.0\n  - anthropics/nonexistent@1.0.0\n",
    );
    let stdoutOutput = "";
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      stdoutOutput += String(chunk);
      return true;
    });
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runSync(["sync"]);
    } finally {
      stdoutSpy.mockRestore();
      process.chdir(originalCwd);
    }
    expect(process.exitCode).toBe(1);
    // skill-a should be installed despite the partial failure
    await expect(
      fs.promises.access(path.join(tmpDir, ".github", "skills", "skill-a")),
    ).resolves.toBeUndefined();
    // Summary shows counts
    expect(stdoutOutput).toMatch(/1 installed.*1 failed|1 failed/i);
  });

  it("AC7: sync init creates .skillkit.yaml template when file does not exist", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runSync(["sync", "init"]);
    } finally {
      process.chdir(originalCwd);
    }
    expect(process.exitCode).toBeUndefined();
    const content = await fs.promises.readFile(path.join(tmpDir, ".skillkit.yaml"), "utf8");
    expect(content).toMatch(/agent:/);
    expect(content).toMatch(/skills:/);
  });

  it("AC8: sync init aborts if file already exists; --force overwrites it", async () => {
    const tmpDir = getPath();
    const yamlPath = path.join(tmpDir, ".skillkit.yaml");
    await fs.promises.writeFile(yamlPath, "agent: roo\nskills: []\n");
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      // Should abort without --force
      let stderrOutput = "";
      const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
        stderrOutput += String(chunk);
        return true;
      });
      await runSync(["sync", "init"]);
      stderrSpy.mockRestore();
      expect(process.exitCode).toBe(1);
      expect(stderrOutput).toMatch(/already exists/i);
      // File content unchanged
      expect(await fs.promises.readFile(yamlPath, "utf8")).toBe("agent: roo\nskills: []\n");

      process.exitCode = undefined;

      // --force should overwrite
      await runSync(["sync", "init", "--force"]);
    } finally {
      process.chdir(originalCwd);
    }
    expect(process.exitCode).toBeUndefined();
    const content = await fs.promises.readFile(yamlPath, "utf8");
    expect(content).toMatch(/agent: copilot/);
  });
});

// ── T024: User Story 4 — skillkit sync local: ref support ────────────────────

describe("skillkit sync — local: ref support (T024)", () => {
  const { getPath } = useTempDir();
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(() => {
    envBackup = { ...process.env };
    process.env.SKILLKIT_REGISTRY = "http://localhost:1"; // unreachable
    process.env.SKILLKIT_TOKEN = "unused";
  });

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
  });

  async function runSync(
    args: string[],
    cwd?: string,
  ): Promise<{ stdout: string; stderr: string }> {
    let stdout = "";
    let stderr = "";
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
    const originalCwd = process.cwd();
    if (cwd) process.chdir(cwd);
    try {
      const program = new Command().exitOverride();
      registerSync(program);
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

  it("T024-AC1: local:my-tool installs from skills.local/, no registry call", async () => {
    const tmpDir = getPath();
    await setupLocalSkill(tmpDir, "my-tool");

    const yamlContent = "agent: copilot\nskills:\n  - local:my-tool\n";
    await fs.promises.writeFile(path.join(tmpDir, ".skillkit.yaml"), yamlContent);

    const { stdout } = await runSync(["sync"], tmpDir);

    // Should install successfully
    expect(stdout).toMatch(/my-tool/);
    expect(stdout).toMatch(/installed.*1|1.*installed/i);

    // Skill content copied to install path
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
  });

  it("T024-AC3: missing skills.local/<name>/ → skill marked failed, non-zero exit", async () => {
    const tmpDir = getPath();
    // No skills.local/missing-skill/ created
    const yamlContent = "agent: copilot\nskills:\n  - local:missing-skill\n";
    await fs.promises.writeFile(path.join(tmpDir, ".skillkit.yaml"), yamlContent);

    const { stdout, stderr } = await runSync(["sync"], tmpDir);

    expect(process.exitCode).toBe(1);
    // Should mention the failed skill
    expect(stdout + stderr).toMatch(/missing-skill/);
    expect(stdout + stderr).toMatch(/failed|not found/i);
  });

  it("T024-FR-010: local: + version key in YAML → validation error, non-zero exit", async () => {
    const tmpDir = getPath();
    await setupLocalSkill(tmpDir, "my-tool");

    // version key alongside local: ref is forbidden (FR-010)
    const yamlContent = "agent: copilot\nskills:\n  - ref: local:my-tool\n    version: '1.0.0'\n";
    await fs.promises.writeFile(path.join(tmpDir, ".skillkit.yaml"), yamlContent);

    const { stderr } = await runSync(["sync"], tmpDir);

    expect(process.exitCode).toBe(1);
    expect(stderr).toMatch(/version.*local|local.*version/i);
  });

  it("T024-FR-010: sync init template contains commented local: example", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      const program = new Command().exitOverride();
      registerSync(program);
      await program.parseAsync(["node", "skillkit", "sync", "init"]);
    } finally {
      process.chdir(originalCwd);
    }
    const content = await fs.promises.readFile(path.join(tmpDir, ".skillkit.yaml"), "utf8");
    expect(content).toMatch(/local:/);
  });
});
