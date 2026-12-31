import path from "node:path";
import fs from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerShow } from "../../cli/src/commands/show.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import { StorageService } from "../../backend/src/services/storage.js";
import { packSkill } from "../../cli/src/lib/packager.js";
import { readSkillManifest } from "../../cli/src/lib/skill-frontmatter.js";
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
    const rawManifest: SkillManifest = await readSkillManifest(MOCK_SKILL_DIR);
    await storage.saveSkill({ ...rawManifest, version: "1.0.0" }, tarball);
    await storage.saveSkill({ ...rawManifest, version: "2.0.0" }, tarball);
    // Note: tarball is in OS tmpdir — no explicit cleanup needed; useTempDir handles storageDir

    process.env.SKILLREG_STORAGE_DIR = storageDir;
    process.env.SKILLREG_TOKEN = "***";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = "***";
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
    expect(output).toMatch(/testing/); // tag from SKILL.md frontmatter
    expect(output).toMatch(/Homepage: https:\/\/example\.com\/mock-skill/);
  });

  it("AC4: shows specific version detail and SKILL.md preview when @version supplied", async () => {
    const output = await runShow(["show", "anthropics/mock-skill@1.0.0"]);
    // Version metadata
    expect(output).toMatch(/1\.0\.0/);
    expect(output).toMatch(/Mock skill for integration testing/);
    expect(output).toMatch(/anthropics/);
    expect(output).toMatch(/Homepage: https:\/\/example\.com\/mock-skill/);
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
    const rawManifest: SkillManifest = await readSkillManifest(MOCK_SKILL_DIR);
    await storage.saveSkill(
      { ...rawManifest, name: "my-tool", organization: "anthropics", version: "2.0.0" },
      tarball,
    );

    process.env.SKILLREG_STORAGE_DIR = storageDir;
    process.env.SKILLREG_TOKEN = "***";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = "***";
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
      path.join(skillDir, "SKILL.md"),
      `---
name: ${name}
description: "Local ${name} skill"
license: "MIT"
metadata:
  organization: local
  author: "local"
  version: "1.0.0"
  tags:
    - "local-tag"
  homepage: "https://example.com/${name}"
---

# ${name}

Local skill.
`,
    );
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
    expect(output).toMatch(/Homepage: https:\/\/example\.com\/my-local-tool/);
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
