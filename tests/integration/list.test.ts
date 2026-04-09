import path from "node:path";
import fs from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerList } from "../../cli/src/commands/list.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import { StorageService } from "../../backend/src/services/storage.js";
import { packSkill } from "../../cli/src/lib/packager.js";
import type { SkillManifest } from "../../backend/src/types/skill.js";
import { createLocalSkillsDir } from "../helpers/localSkillFixture.js";

/**
 * User Story 2 — Browse and search available skills
 * Acceptance Criteria: spec-init.md User Story 2 list AC (1–2)
 */
describe("skillkit list", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");

    // Seed storage: mock-skill v1.0.0 (tags: ['testing']) and v2.0.0 (tags: ['testing', 'mcp'])
    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, "skill.json"), "utf8"),
    ) as SkillManifest;
    await storage.saveSkill({ ...rawManifest, version: "1.0.0" }, tarball);
    await storage.saveSkill(
      { ...rawManifest, version: "2.0.0", tags: ["testing", "mcp"] },
      tarball,
    );
    // Note: tarball is in OS tmpdir — no explicit cleanup needed; useTempDir handles storageDir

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

  async function runList(args: string[]): Promise<string> {
    let output = "";
    const logSpy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
      output += a.join(" ") + "\n";
    });
    const writeSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      output += String(chunk);
      return true;
    });
    try {
      const program = new Command().exitOverride();
      registerList(program);
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      logSpy.mockRestore();
      writeSpy.mockRestore();
    }
    return output;
  }

  it("AC1: renders a table with NAME, VERSION, DOWNLOADS columns (no description)", async () => {
    const output = await runList(["list"]);
    expect(output).toMatch(/NAME/);
    expect(output).toMatch(/VERSION/);
    expect(output).toMatch(/DOWNLOADS/);
    expect(output).toMatch(/anthropics\/mock-skill/);
    expect(output).toMatch(/\d+\.\d+\.\d+/);
    expect(output).not.toMatch(/Mock skill for integration testing/);
  });

  it("AC2: filters results when --search mcp is provided", async () => {
    // v2.0.0 has 'mcp' tag — should appear when filtering by 'mcp'
    const mcp = await runList(["list", "--search", "mcp"]);
    expect(mcp).toMatch(/anthropics\/mock-skill/);

    // A term matching nothing should yield an empty list message
    const none = await runList(["list", "--search", "nonexistent-xyz-9999"]);
    expect(none).toMatch(/No skills found/i);
  });
});

// ── T010: User Story 1 — local skill support in `skillkit list` ──────────────

describe("skillkit list — local skill support (T010)", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;
  let originalCwd: string;

  beforeEach(async () => {
    envBackup = { ...process.env };
    originalCwd = process.cwd();

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");

    // Seed storage with one registry skill
    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, "skill.json"), "utf8"),
    ) as SkillManifest;
    await storage.saveSkill({ ...rawManifest, version: "1.0.0" }, tarball);

    process.env.STORAGE_DIR = storageDir;
    process.env.REGISTRY_TOKEN = "test-token";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = "test-token";
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await server?.close();
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
  });

  async function runList(args: string[]): Promise<{ stdout: string; stderr: string }> {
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
    const logSpy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
      stdout += a.join(" ") + "\n";
    });
    try {
      const program = new Command().exitOverride();
      registerList(program);
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
      logSpy.mockRestore();
    }
    return { stdout, stderr };
  }

  it("T010-AC1: local skill appears with [local] badge in output", async () => {
    const tmpDir = getPath();
    await createLocalSkillsDir(tmpDir, ["my-tool"]);
    process.chdir(tmpDir);

    const { stdout } = await runList(["list"]);
    expect(stdout).toMatch(/my-tool/);
    expect(stdout).toMatch(/\[local\]/);
    // Registry skill also appears
    expect(stdout).toMatch(/anthropics\/mock-skill/);
  });

  it("T010-AC2: no skills.local/ → registry skills shown normally, no error", async () => {
    const tmpDir = getPath();
    // No skills.local/ created
    process.chdir(tmpDir);

    const { stdout, stderr } = await runList(["list"]);
    expect(stdout).toMatch(/anthropics\/mock-skill/);
    expect(stderr).not.toMatch(/Error/i);
    expect(stdout).not.toMatch(/\[local\]/);
  });

  it("T010-AC3: empty skills.local/ → registry only, no error", async () => {
    const tmpDir = getPath();
    await fs.promises.mkdir(path.join(tmpDir, "skills.local"), { recursive: true });
    process.chdir(tmpDir);

    const { stdout, stderr } = await runList(["list"]);
    expect(stdout).toMatch(/anthropics\/mock-skill/);
    expect(stderr).not.toMatch(/Error/i);
    expect(stdout).not.toMatch(/\[local\]/);
  });

  it("T010-AC4: --search matches local skill by dirName", async () => {
    const tmpDir = getPath();
    await createLocalSkillsDir(tmpDir, ["my-tool"]);
    process.chdir(tmpDir);

    // "my-tool" dirName should match
    const { stdout } = await runList(["list", "--search", "my-tool"]);
    expect(stdout).toMatch(/my-tool/);
    expect(stdout).toMatch(/\[local\]/);
  });

  it("T010-AC4b: --search matches local skill by tags", async () => {
    const tmpDir = getPath();
    await createLocalSkillsDir(tmpDir, ["my-tool"]); // my-tool has tags: ["local", "tool"]
    process.chdir(tmpDir);

    const { stdout } = await runList(["list", "--search", "tool"]);
    expect(stdout).toMatch(/my-tool/);
    expect(stdout).toMatch(/\[local\]/);
  });

  it("T010-FR-003: local skills sorted before registry skills in output", async () => {
    const tmpDir = getPath();
    await createLocalSkillsDir(tmpDir, ["my-tool"]);
    process.chdir(tmpDir);

    const { stdout } = await runList(["list"]);
    const localIdx = stdout.indexOf("my-tool");
    const registryIdx = stdout.indexOf("anthropics/mock-skill");
    expect(localIdx).toBeGreaterThanOrEqual(0);
    expect(registryIdx).toBeGreaterThanOrEqual(0);
    expect(localIdx).toBeLessThan(registryIdx);
  });

  it("T010-FR-017: draft local skill shows [draft] badge alongside [local]", async () => {
    const tmpDir = getPath();
    await createLocalSkillsDir(tmpDir, ["draft-skill"]);
    process.chdir(tmpDir);

    const { stdout } = await runList(["list"]);
    expect(stdout).toMatch(/draft-skill/);
    expect(stdout).toMatch(/\[local\]/);
    expect(stdout).toMatch(/\[draft\]/);
  });

  it("T010-FR-004a: registry unreachable → local skills shown + stderr warning, exit 0", async () => {
    const tmpDir = getPath();
    await createLocalSkillsDir(tmpDir, ["my-tool"]);
    process.chdir(tmpDir);

    // Point to a non-existent registry
    process.env.SKILLKIT_REGISTRY = "http://localhost:1";

    const { stdout, stderr } = await runList(["list"]);
    expect(stdout).toMatch(/my-tool/);
    expect(stdout).toMatch(/\[local\]/);
    expect(stderr).toMatch(/registry unreachable/i);
    expect(process.exitCode).toBeFalsy();
  });
});
