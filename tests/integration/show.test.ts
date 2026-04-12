import path from "node:path";
import fs from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerShow } from "../../cli/src/commands/show.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import { StorageService } from "../../backend/src/services/storage.js";
import { packSkill } from "../../cli/src/lib/packager.js";
import type { SkillManifest } from "../../backend/src/types/skill.js";

/**
 * User Story 2 — Browse and search available skills
 * Acceptance Criteria: spec-init.md User Story 2 show AC (3–4)
 */
describe("skillkit show", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");

    // Seed storage: mock-skill with two versions
    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, "skill.json"), "utf8"),
    ) as SkillManifest;
    await storage.saveSkill({ ...rawManifest, version: "1.0.0" }, tarball);
    await storage.saveSkill({ ...rawManifest, version: "2.0.0" }, tarball);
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

  async function runShow(args: string[]): Promise<string> {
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
      registerShow(program);
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      logSpy.mockRestore();
      writeSpy.mockRestore();
    }
    return output;
  }

  it("AC3: shows all versions, description, author, tags for a multi-version skill", async () => {
    const output = await runShow(["show", "anthropics/mock-skill"]);
    // Both versions must be listed
    expect(output).toMatch(/1\.0\.0/);
    expect(output).toMatch(/2\.0\.0/);
    // Description, author, and tags from manifest must appear
    expect(output).toMatch(/Mock skill for integration testing/);
    expect(output).toMatch(/anthropics/);
    expect(output).toMatch(/testing/); // tag from skill.json
  });

  it("AC4: shows specific version detail and SKILL.md preview when @version supplied", async () => {
    const output = await runShow(["show", "anthropics/mock-skill@1.0.0"]);
    // Version metadata
    expect(output).toMatch(/1\.0\.0/);
    expect(output).toMatch(/Mock skill for integration testing/);
    expect(output).toMatch(/anthropics/);
    // First 50 lines of SKILL.md content must appear in preview
    expect(output).toMatch(/Mock Skill|Mock skill used in integration tests/i);
  });
});

describe("skillkit show — local skill support (T030)", () => {
  const { getPath } = useTempDir();
  let envBackup: NodeJS.ProcessEnv;
  let server: { baseUrl: string; close: () => Promise<void> };

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");

    // Seed storage with a registry version of my-tool (for combined local+registry test)
    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, "skill.json"), "utf8"),
    ) as SkillManifest;
    await storage.saveSkill(
      { ...rawManifest, name: "anthropics/my-tool", version: "2.0.0" },
      tarball,
    );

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

  async function runShow(
    args: string[],
    cwd?: string,
  ): Promise<{ output: string; stderr: string }> {
    let output = "";
    let stderr = "";
    const logSpy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
      output += a.join(" ") + "\n";
    });
    const writeSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      output += String(chunk);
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
      registerShow(program);
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      logSpy.mockRestore();
      writeSpy.mockRestore();
      stderrSpy.mockRestore();
      if (cwd) process.chdir(originalCwd);
    }
    return { output, stderr };
  }

  async function createLocalSkill(tmpDir: string, name: string): Promise<void> {
    const skillDir = path.join(tmpDir, "skills.local", name);
    await fs.promises.mkdir(skillDir, { recursive: true });
    await fs.promises.writeFile(
      path.join(skillDir, "skill.json"),
      JSON.stringify({
        name,
        version: "1.0.0",
        description: `Local ${name} skill`,
        author: "local",
        tags: ["local-tag"],
        license: "MIT",
      }),
    );
    await fs.promises.writeFile(path.join(skillDir, "SKILL.md"), `# ${name}\nLocal skill.\n`);
  }

  it("T030-AC1: local-only skill shows metadata, Location:, [local] label", async () => {
    const tmpDir = getPath();
    await createLocalSkill(tmpDir, "my-local-tool");
    // Use unreachable registry so only local results possible
    process.env.SKILLKIT_REGISTRY = "http://localhost:1";

    const { output } = await runShow(["show", "my-local-tool"], tmpDir);

    expect(output).toMatch(/\[local\]/i);
    expect(output).toMatch(/my-local-tool/);
    expect(output).toMatch(/1\.0\.0/);
    expect(output).toMatch(/Location:/i);
    expect(output).toMatch(/skills\.local/);
    expect(process.exitCode).toBeUndefined();
  });

  it("T030-AC2: skill in both local and registry — local section shown first, then registry", async () => {
    const tmpDir = getPath();
    await createLocalSkill(tmpDir, "my-tool");

    const { output } = await runShow(["show", "my-tool"], tmpDir);

    // Local section must appear
    expect(output).toMatch(/\[local\]/i);
    // Registry section must also appear (version 2.0.0 from anthropics/my-tool)
    expect(output).toMatch(/\[registry\]|registry/i);
    expect(output).toMatch(/2\.0\.0/);
    // Local section before registry section
    const localIdx = output.indexOf("[local]");
    const registryIdx = output.search(/\[registry\]|registry/i);
    expect(localIdx).toBeLessThan(registryIdx);
    expect(process.exitCode).toBeUndefined();
  });

  it("T030-AC3: name not found locally or in registry → error + non-zero exit", async () => {
    const tmpDir = getPath();
    // No local skill, no registry skill for this name
    process.env.SKILLKIT_REGISTRY = "http://localhost:1";

    const { stderr } = await runShow(["show", "totally-unknown"], tmpDir);

    expect(process.exitCode).toBe(1);
    expect(stderr).toMatch(/not found|unknown/i);
  });
});

describe("skillkit show — readme field support", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");
    const storage = new StorageService(storageDir);

    // Build a skill with README.md declared via the "readme" field
    const skillSrcDir = path.join(tmpDir, "skill-src");
    await fs.promises.mkdir(skillSrcDir, { recursive: true });
    await fs.promises.writeFile(
      path.join(skillSrcDir, "skill.json"),
      JSON.stringify({
        name: "anthropics/readme-skill",
        version: "1.0.0",
        description: "Skill with readme",
        author: "anthropics",
        tags: ["test"],
        license: "MIT",
        readme: "README.md",
      }),
    );
    await fs.promises.writeFile(
      path.join(skillSrcDir, "SKILL.md"),
      "# readme-skill\nInstructions.\n",
    );
    await fs.promises.writeFile(
      path.join(skillSrcDir, "README.md"),
      "# readme-skill README\nHuman-readable docs.\n",
    );

    // Also seed a skill WITHOUT a readme field (fallback to SKILL.md)
    const noReadmeSkillDir = path.join(tmpDir, "skill-src-no-readme");
    await fs.promises.mkdir(noReadmeSkillDir, { recursive: true });
    await fs.promises.writeFile(
      path.join(noReadmeSkillDir, "skill.json"),
      JSON.stringify({
        name: "anthropics/no-readme-skill",
        version: "1.0.0",
        description: "Skill without readme field",
        author: "anthropics",
        tags: ["test"],
        license: "MIT",
      }),
    );
    await fs.promises.writeFile(
      path.join(noReadmeSkillDir, "SKILL.md"),
      "# no-readme-skill\nJust instructions.\n",
    );

    const { packSkill: packIt } = await import("../../cli/src/lib/packager.js");
    const tarball1 = await packIt(skillSrcDir);
    const tarball2 = await packIt(noReadmeSkillDir);

    const m1 = JSON.parse(
      await fs.promises.readFile(path.join(skillSrcDir, "skill.json"), "utf8"),
    ) as SkillManifest;
    const m2 = JSON.parse(
      await fs.promises.readFile(path.join(noReadmeSkillDir, "skill.json"), "utf8"),
    ) as SkillManifest;

    await storage.saveSkill(m1, tarball1);
    await storage.saveSkill(m2, tarball2);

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

  async function runShow(args: string[]): Promise<string> {
    let output = "";
    const logSpy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
      output += a.join(" ") + "\n";
    });
    try {
      const program = new Command().exitOverride();
      registerShow(program);
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      logSpy.mockRestore();
    }
    return output;
  }

  it("shows README.md content when readme field is set in skill.json", async () => {
    const output = await runShow(["show", "anthropics/readme-skill@1.0.0"]);
    expect(output).toMatch(/README\.md preview/i);
    expect(output).toMatch(/Human-readable docs/);
    // SKILL.md content must NOT be shown as the preview when readme is set
    expect(output).not.toMatch(/Instructions\./);
  });

  it("falls back to SKILL.md when no readme field is set", async () => {
    const output = await runShow(["show", "anthropics/no-readme-skill@1.0.0"]);
    expect(output).toMatch(/SKILL\.md preview/i);
    expect(output).toMatch(/Just instructions/);
  });
});

describe("skillkit show — readme fallback when readme file missing from tarball", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");
    const storage = new StorageService(storageDir);

    // Build a tarball that has SKILL.md but NOT README.md, yet the manifest declares readme: "README.md"
    const skillSrcDir = path.join(tmpDir, "skill-src");
    await fs.promises.mkdir(skillSrcDir, { recursive: true });
    // skill.json without readme field so packSkill won't require README.md
    await fs.promises.writeFile(
      path.join(skillSrcDir, "skill.json"),
      JSON.stringify({
        name: "anthropics/missing-readme-skill",
        version: "1.0.0",
        description: "Skill with missing readme in tarball",
        author: "anthropics",
        tags: ["test"],
        license: "MIT",
      }),
    );
    await fs.promises.writeFile(
      path.join(skillSrcDir, "SKILL.md"),
      "# missing-readme-skill\nFallback content.\n",
    );
    // Pack without readme (tarball has only SKILL.md + skill.json)
    const tarballPath = await packSkill(skillSrcDir);

    // Save with a manifest that claims readme: "README.md" — the tarball doesn't have it
    const manifest: SkillManifest = {
      name: "anthropics/missing-readme-skill",
      version: "1.0.0",
      description: "Skill with missing readme in tarball",
      author: "anthropics",
      tags: ["test"],
      license: "MIT",
      readme: "README.md",
    };
    await storage.saveSkill(manifest, tarballPath);
    await fs.promises.unlink(tarballPath);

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

  async function runShow(args: string[]): Promise<string> {
    let output = "";
    const logSpy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
      output += a.join(" ") + "\n";
    });
    try {
      const program = new Command().exitOverride();
      registerShow(program);
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      logSpy.mockRestore();
    }
    return output;
  }

  it("falls back to SKILL.md when readme is specified but missing from tarball", async () => {
    const output = await runShow(["show", "anthropics/missing-readme-skill@1.0.0"]);
    // Should show SKILL.md content as fallback
    expect(output).toMatch(/SKILL\.md preview/i);
    expect(output).toMatch(/Fallback content/);
    // README.md preview label should not appear (we fell back to SKILL.md)
    expect(output).not.toMatch(/README\.md preview/i);
    expect(process.exitCode).toBeUndefined();
  });
});
