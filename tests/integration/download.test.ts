import path from "node:path";
import fs from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerDownload } from "../../cli/src/commands/download.js";
import { AGENT_GLOBAL_PATHS } from "../../cli/src/lib/agent-paths.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import { StorageService } from "../../backend/src/services/storage.js";
import { packSkill } from "../../cli/src/lib/packager.js";
import type { SkillManifest } from "../../backend/src/types/skill.js";
import * as yaml from "js-yaml";
import {
  runInteractiveAgentSelect,
  runInstallTypeSelect,
  runSkillSelect,
  runReviewStep,
  runConfirmStep,
  installSelectedSkills,
  reportOutcomes,
} from "../../cli/src/lib/interactive-flow.js";

// ─── Mock interactive-flow.ts so @inquirer/prompts is never invoked ──────────
// (Mocking a local transformed module is reliable in forks pool; mocking ESM
// node_modules like @inquirer/prompts is not in vitest 1.x.)
vi.mock("../../cli/src/lib/interactive-flow.js", () => ({
  readBrandName: vi.fn().mockResolvedValue("TestBrand"),
  readCliVersion: vi.fn().mockResolvedValue("0.1.0"),
  runInteractiveAgentSelect: vi.fn(),
  runInstallTypeSelect: vi.fn().mockImplementation(async (opts: { global?: boolean }) => {
    return opts.global ?? false;
  }),
  runSkillSelect: vi.fn(),
  runReviewStep: vi.fn().mockResolvedValue(undefined),
  runConfirmStep: vi.fn(),
  installSelectedSkills: vi.fn(),
  reportOutcomes: vi.fn(),
}));

function parseSkillMd(content: string): { frontmatter: Record<string, unknown>; body: string } {
  const match = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    throw new Error("SKILL.md has no valid YAML frontmatter block");
  }

  return {
    frontmatter: (yaml.load(match[1]) as Record<string, unknown> | null) ?? {},
    body: match[2],
  };
}

function renderSkillMd(frontmatter: Record<string, unknown>, body: string): string {
  return `---\n${yaml.dump(frontmatter, { lineWidth: -1 }).trimEnd()}\n---\n${body}`;
}

async function createLocalFileSkillFixture(baseDir: string): Promise<string> {
  const skillDir = path.join(baseDir, "local-file-skill");
  await fs.promises.cp(MOCK_SKILL_DIR, skillDir, { recursive: true });
  const manifestPath = path.join(skillDir, "SKILL.md");
  const raw = await fs.promises.readFile(manifestPath, "utf8");
  const { frontmatter, body } = parseSkillMd(raw);
  frontmatter.name = "mock-skill";
  frontmatter.organization = "anthropics";
  frontmatter.author = "anthropics";
  await fs.promises.writeFile(manifestPath, renderSkillMd(frontmatter, body), "utf8");
  return skillDir;
}

/**
 * User Story 1 — Download and install a skill
 * Acceptance Criteria: spec-init.md User Story 1 (AC 1–6)
 */
describe("skillkit download", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");

    // Seed the storage with mock skill (two versions)
    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, "skill.json"), "utf8"),
    ) as SkillManifest;
    await storage.saveSkill({ ...rawManifest, version: "1.0.0" }, tarball);
    await storage.saveSkill({ ...rawManifest, version: "2.0.0" }, tarball);
    await fs.promises.unlink(tarball);

    process.env.SKILLREG_STORAGE_DIR = storageDir;
    process.env.SKILLREG_TOKEN = "test-token";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = "test-token";
  });

  afterEach(async () => {
    await server?.close();
    // Restore env vars
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
  });

  async function runDownload(args: string[]): Promise<void> {
    const program = new Command().exitOverride();
    registerDownload(program);
    await program.parseAsync(["node", "skillkit", ...args]);
  }

  it("AC1: installs to .github/skills/<name>/ for --agent copilot", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runDownload(["download", "anthropics/mock-skill", "--agent", "copilot"]);
    } finally {
      process.chdir(originalCwd);
    }
    const skillsBase = path.join(tmpDir, ".github", "skills");
    const installPath = path.join(skillsBase, "mock-skill");
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
    // SKILL.md is preserved in the install dir as the canonical manifest
    await expect(fs.promises.access(path.join(installPath, "SKILL.md"))).resolves.toBeUndefined();
    // meta store must be written at the skills base
    await expect(
      fs.promises.access(path.join(skillsBase, ".skillkit-meta.json")),
    ).resolves.toBeUndefined();
  });

  it("prompts install scope when --global is omitted (with ref download)", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      vi.mocked(runInstallTypeSelect).mockClear();
      vi.mocked(runInstallTypeSelect).mockResolvedValueOnce(false);
      await runDownload(["download", "anthropics/mock-skill", "--agent", "copilot"]);
    } finally {
      process.chdir(originalCwd);
    }

    expect(vi.mocked(runInstallTypeSelect)).toHaveBeenCalledOnce();
    expect(vi.mocked(runInstallTypeSelect)).toHaveBeenCalledWith({ global: undefined });
  });

  it("AC2: installs to .claude/skills/<name>/ for --agent claude", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runDownload(["download", "anthropics/mock-skill", "--agent", "claude"]);
    } finally {
      process.chdir(originalCwd);
    }
    const installPath = path.join(tmpDir, ".claude", "skills", "mock-skill");
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
    await expect(fs.promises.access(path.join(installPath, "SKILL.md"))).resolves.toBeUndefined();
  });

  it("AC3: installs to .roo/skills/<name>/ for --agent roo", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runDownload(["download", "anthropics/mock-skill", "--agent", "roo"]);
    } finally {
      process.chdir(originalCwd);
    }
    const installPath = path.join(tmpDir, ".roo", "skills", "mock-skill");
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
    await expect(fs.promises.access(path.join(installPath, "SKILL.md"))).resolves.toBeUndefined();
  });

  it("AC-dsh1: installs to .agents/skills/<name>/ for --agent dsh", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runDownload(["download", "anthropics/mock-skill", "--agent", "dsh"]);
    } finally {
      process.chdir(originalCwd);
    }
    const skillsBase = path.join(tmpDir, ".agents", "skills");
    const installPath = path.join(skillsBase, "mock-skill");
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
    await expect(fs.promises.access(path.join(installPath, "SKILL.md"))).resolves.toBeUndefined();
    // meta store must be written at the DSH skills base
    await expect(
      fs.promises.access(path.join(skillsBase, ".skillkit-meta.json")),
    ).resolves.toBeUndefined();
  });

  it("AC4: installs to custom path when --output is specified", async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, "custom-skills");
    await runDownload(["download", "anthropics/mock-skill", "--output", outputPath]);
    const installPath = path.join(outputPath, "mock-skill");
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
    // SKILL.md is preserved in the install dir as the canonical manifest
    await expect(fs.promises.access(path.join(installPath, "SKILL.md"))).resolves.toBeUndefined();
    // meta store must be written at the output base
    await expect(
      fs.promises.access(path.join(outputPath, ".skillkit-meta.json")),
    ).resolves.toBeUndefined();
  });

  it("AC5: downloads specified version when @version is provided", async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, "skills-versioned");
    await runDownload(["download", "anthropics/mock-skill@1.0.0", "--output", outputPath]);
    const installPath = path.join(outputPath, "mock-skill");
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
    await expect(fs.promises.access(path.join(installPath, "SKILL.md"))).resolves.toBeUndefined();
    // meta store records the pinned version
    const meta = JSON.parse(
      await fs.promises.readFile(path.join(outputPath, ".skillkit-meta.json"), "utf8"),
    ) as { skills: Record<string, { version: string }> };
    expect(meta.skills["mock-skill"]?.version).toBe("1.0.0");
  });

  it("AC6: errors with available versions when specified version does not exist", async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, "skills-missing");
    // Capture stderr output before mockRestore clears mock.calls
    let stderrOutput = "";
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderrOutput += String(chunk);
      return true;
    });
    try {
      await runDownload(["download", "anthropics/mock-skill@99.0.0", "--output", outputPath]);
    } finally {
      stderrSpy.mockRestore();
    }
    expect(process.exitCode).toBe(1);
    expect(stderrOutput).toMatch(/1\.0\.0|2\.0\.0/);
  });

  /** Remove a globally installed skill and its meta entry (test isolation). */
  async function cleanupGlobalInstall(agent: string, skillName: string): Promise<void> {
    const globalBase = AGENT_GLOBAL_PATHS[agent];
    await fs.promises.rm(path.join(globalBase, skillName), { recursive: true, force: true });
    await fs.promises.rm(path.join(globalBase, ".skillkit-meta.json"), { force: true });
  }

  it("AC-global1: --global installs to ~/.copilot/skills/<name>/ for --agent copilot", async () => {
    const globalBase = AGENT_GLOBAL_PATHS["copilot"];
    const installDir = path.join(globalBase, "mock-skill");
    try {
      await runDownload(["download", "anthropics/mock-skill", "--agent", "copilot", "--global"]);
      await expect(fs.promises.access(installDir)).resolves.toBeUndefined();
      await expect(
        fs.promises.access(path.join(globalBase, ".skillkit-meta.json")),
      ).resolves.toBeUndefined();
    } finally {
      await cleanupGlobalInstall("copilot", "mock-skill");
    }
  });

  it("AC-global2: --global installs to ~/.claude/skills/<name>/ for --agent claude", async () => {
    const installDir = path.join(AGENT_GLOBAL_PATHS["claude"], "mock-skill");
    try {
      await runDownload(["download", "anthropics/mock-skill", "--agent", "claude", "--global"]);
      await expect(fs.promises.access(installDir)).resolves.toBeUndefined();
    } finally {
      await cleanupGlobalInstall("claude", "mock-skill");
    }
  });

  it("AC-global3: --global installs to ~/.roo/skills/<name>/ for --agent roo", async () => {
    const installDir = path.join(AGENT_GLOBAL_PATHS["roo"], "mock-skill");
    try {
      await runDownload(["download", "anthropics/mock-skill", "--agent", "roo", "--global"]);
      await expect(fs.promises.access(installDir)).resolves.toBeUndefined();
    } finally {
      await cleanupGlobalInstall("roo", "mock-skill");
    }
  });

  it("AC-global-dsh: --global installs to $DSH_HOME/skills/<name>/ for --agent dsh", async () => {
    // Keep the test hermetic: point DSH_HOME at a temp directory instead of the real DSH home.
    const dshHome = path.join(getPath(), "dsh-home");
    process.env.DSH_HOME = dshHome;
    const skillsBase = path.join(dshHome, "skills");
    const installDir = path.join(skillsBase, "mock-skill");

    await runDownload(["download", "anthropics/mock-skill", "--agent", "dsh", "--global"]);

    await expect(fs.promises.access(installDir)).resolves.toBeUndefined();
    await expect(fs.promises.access(path.join(installDir, "SKILL.md"))).resolves.toBeUndefined();
    await expect(
      fs.promises.access(path.join(skillsBase, ".skillkit-meta.json")),
    ).resolves.toBeUndefined();
  });

  it("AC-global4: --global uses the agent returned by interactive select when --agent is omitted", async () => {
    // Without --agent, runInteractiveAgentSelect is called; mock it to return "copilot"
    vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("copilot");
    const installDir = path.join(AGENT_GLOBAL_PATHS["copilot"], "mock-skill");
    try {
      vi.mocked(runInteractiveAgentSelect).mockClear();
      vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("copilot");
      await runDownload(["download", "anthropics/mock-skill", "--global"]);
      expect(vi.mocked(runInteractiveAgentSelect)).toHaveBeenCalledOnce();
      await expect(fs.promises.access(installDir)).resolves.toBeUndefined();
    } finally {
      await cleanupGlobalInstall("copilot", "mock-skill");
    }
  });

  it("AC-global5: --output overrides --global (output path takes precedence)", async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, "explicit-output");
    await runDownload(["download", "anthropics/mock-skill", "--global", "--output", outputPath]);
    const installPath = path.join(outputPath, "mock-skill");
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
    // Must NOT have been installed in global home dir
    const globalBase = AGENT_GLOBAL_PATHS["copilot"];
    await expect(fs.promises.access(path.join(globalBase, "mock-skill"))).rejects.toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Local file install: file:// URI support
// ─────────────────────────────────────────────────────────────────────────────

/** Shape of the `.skillkit-meta.json` skills map as returned from disk. */
type MetaSkillEntry = { version: string; ref: string };

describe("skillkit download file:// (local install)", () => {
  const { getPath } = useTempDir();

  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };
    vi.clearAllMocks();
  });

  afterEach(async () => {
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
    vi.clearAllMocks();
  });

  async function runDownload(args: string[]): Promise<{ stdout: string; stderr: string }> {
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
    try {
      const program = new Command().exitOverride();
      registerDownload(program);
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }
    return { stdout, stderr };
  }

  it("local-dir: installs from a local skill directory using file:// URI", async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, "skills-output");
    const skillDir = await createLocalFileSkillFixture(tmpDir);
    const ref = `file://${skillDir}`;

    const { stdout } = await runDownload(["download", ref, "--output", outputPath]);

    // Skill content extracted into <skillsBase>/mock-skill/
    const installPath = path.join(outputPath, "mock-skill");
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();

    // SKILL.md IS extracted into the install dir (canonical manifest)
    await expect(fs.promises.access(path.join(installPath, "SKILL.md"))).resolves.toBeUndefined();

    // Meta store recorded
    const metaRaw = await fs.promises.readFile(
      path.join(outputPath, ".skillkit-meta.json"),
      "utf8",
    );
    const meta = JSON.parse(metaRaw) as { skills: Record<string, MetaSkillEntry> };
    expect(meta.skills["mock-skill"]?.version).toBe("0.1.0");
    expect(meta.skills["mock-skill"]?.ref).toBe("anthropics/mock-skill");

    // Success message on stdout
    expect(stdout).toMatch(/✓ Installed anthropics\/mock-skill@0\.1\.0/);
  });

  it("local-package: installs from a pre-built .skill package using file:// URI", async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, "skills-tgz");
    const skillDir = await createLocalFileSkillFixture(tmpDir);

    // Pack the mock skill into a .skill package
    const tarball = await packSkill(skillDir);
    try {
      const ref = `file://${tarball}`;
      const { stdout } = await runDownload(["download", ref, "--output", outputPath]);

      const installPath = path.join(outputPath, "mock-skill");
      await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
      // SKILL.md IS extracted (canonical manifest)
      await expect(fs.promises.access(path.join(installPath, "SKILL.md"))).resolves.toBeUndefined();

      const metaRaw = await fs.promises.readFile(
        path.join(outputPath, ".skillkit-meta.json"),
        "utf8",
      );
      const meta = JSON.parse(metaRaw) as { skills: Record<string, MetaSkillEntry> };
      expect(meta.skills["mock-skill"]?.version).toBe("0.1.0");

      expect(stdout).toMatch(/✓ Installed anthropics\/mock-skill@0\.1\.0/);
    } finally {
      await fs.promises.rm(tarball, { force: true });
    }
  });

  it("local-force: --force reinstalls even when same version already installed", async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, "skills-force");
    const skillDir = await createLocalFileSkillFixture(tmpDir);
    const ref = `file://${skillDir}`;

    // First install — should succeed
    const { stdout: stdout1 } = await runDownload(["download", ref, "--output", outputPath]);
    expect(stdout1).toMatch(/✓ Installed/);

    // Second install without --force — same version already present, skip silently
    const { stdout: stdout2 } = await runDownload(["download", ref, "--output", outputPath]);
    expect(stdout2).toBe(""); // no output because skipped

    // Third install with --force — should re-run and print success even if same version
    const { stdout: stdout3 } = await runDownload([
      "download",
      ref,
      "--output",
      outputPath,
      "--force",
    ]);
    expect(stdout3).toMatch(/✓ Installed anthropics\/mock-skill@0\.1\.0/);
  });

  it("local-error-missing: errors when path does not exist", async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, "skills-err");
    const ref = "file:///nonexistent/path/to/skill";

    const { stderr } = await runDownload(["download", ref, "--output", outputPath]);
    expect(process.exitCode).toBe(1);
    expect(stderr).toMatch(/does not exist|ENOENT/i);
  });

  it("local-error-not-package: errors when path is a plain file (not .skill/.tgz)", async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, "skills-bad");

    // Create a plain text file (not a .tgz)
    const plainFile = path.join(tmpDir, "not-a-skill.txt");
    await fs.promises.writeFile(plainFile, "not a skill");

    const ref = `file://${plainFile}`;
    const { stderr } = await runDownload(["download", ref, "--output", outputPath]);
    expect(process.exitCode).toBe(1);
    expect(stderr).toMatch(/directory or a \.skill\/.tgz package/);
  });

  it("local-error-invalid-uri: errors on a malformed file:// URI", async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, "skills-uri");

    // "file://host/path" with a non-empty, non-localhost host is invalid on Linux
    const { stderr } = await runDownload([
      "download",
      "file://somehost/nonexistent-skill",
      "--output",
      outputPath,
    ]);
    expect(process.exitCode).toBe(1);
    expect(stderr).toMatch(/Invalid file:\/\/ URI|does not exist/i);
  });

  it("local-error-invalid-manifest: errors when SKILL.md is missing required fields", async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, "skills-manifest-err");

    // Create a skill dir with incomplete SKILL.md frontmatter (missing version, license, etc.)
    const badSkillDir = path.join(tmpDir, "bad-skill");
    await fs.promises.mkdir(badSkillDir);
    await fs.promises.writeFile(
      path.join(badSkillDir, "SKILL.md"),
      `---
name: anthropics/bad-skill
description: "Bad skill"
---

# Bad Skill
`,
    );

    const ref = `file://${badSkillDir}`;
    const { stderr } = await runDownload(["download", ref, "--output", outputPath]);
    expect(process.exitCode).toBe(1);
    expect(stderr).toMatch(/missing required field/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Phase 3 — User Story 1: Browse And Select Skills Interactively
// T009, T009b, T010, T011, T012, T013
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Interactive mode integration tests.
 * interactive-flow.ts is fully mocked — no real TUI opens.
 * The registry server is started real; 11 skills are seeded per test run.
 */
describe("skillkit download (interactive mode — US1)", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };
    vi.clearAllMocks();

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");

    // Seed registry with 11 skills so catalog is non-trivial (T012: >10 entries)
    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, "skill.json"), "utf8"),
    ) as SkillManifest;

    for (let i = 1; i <= 11; i++) {
      const skillName = `skill-${String(i).padStart(2, "0")}`;
      await storage.saveSkill(
        {
          ...rawManifest,
          name: skillName,
          organization: "testorg",
          author: "testorg",
          description: `Test skill ${i}`,
          version: "1.0.0",
        },
        tarball,
      );
    }
    await fs.promises.unlink(tarball);

    process.env.SKILLREG_STORAGE_DIR = storageDir;
    process.env.SKILLREG_TOKEN = "test-token";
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
    vi.clearAllMocks();
  });

  /** Run `skillkit download [extraArgs...]` and capture stdout/stderr */
  async function runInteractiveDownload(
    extraArgs: string[] = [],
    cwd?: string,
  ): Promise<{ stdoutOutput: string; stderrOutput: string }> {
    let stdoutOutput = "";
    let stderrOutput = "";

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdoutOutput += String(chunk);
      return true;
    });
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderrOutput += String(chunk);
      return true;
    });

    const originalCwd = process.cwd();
    if (cwd) process.chdir(cwd);
    try {
      const program = new Command().exitOverride();
      registerDownload(program);
      await program.parseAsync(["node", "skillkit", "download", ...extraArgs]);
    } finally {
      if (cwd) process.chdir(originalCwd);
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }

    return { stdoutOutput, stderrOutput };
  }

  // ── T009: AC1 — no-arg download enters interactive mode ──────────────────

  it("T009: no-arg download enters interactive mode (does not call parseRef)", async () => {
    vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("copilot");
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-01"]);

    const tmpDir = getPath();
    const { stderrOutput } = await runInteractiveDownload([], tmpDir);

    // Should NOT have any missing-ref or parseRef errors
    expect(stderrOutput).not.toMatch(/Missing|required|parseRef/i);
    expect(process.exitCode).not.toBe(1);
    // Interactive flow functions must have been invoked (vs parseRef path)
    expect(vi.mocked(runSkillSelect)).toHaveBeenCalledOnce();
  });

  // ── T009b: Edge — empty catalog exits gracefully ──────────────────────────

  it("T009b: empty catalog exits with code 0 and friendly message", async () => {
    // Start a separate server with empty storage
    const emptyStorageDir = path.join(getPath(), "empty-storage");
    await fs.promises.mkdir(emptyStorageDir, { recursive: true });
    process.env.SKILLREG_STORAGE_DIR = emptyStorageDir;
    const emptyServer = await startMockServer();
    process.env.SKILLKIT_REGISTRY = emptyServer.baseUrl;

    try {
      const tmpDir = getPath();
      const { stdoutOutput, stderrOutput } = await runInteractiveDownload([], tmpDir);

      // No interactive prompt functions should have been called
      expect(vi.mocked(runInteractiveAgentSelect)).not.toHaveBeenCalled();
      expect(vi.mocked(runSkillSelect)).not.toHaveBeenCalled();

      // Friendly message in stdout; process exits cleanly
      expect(stdoutOutput).toMatch(/No skills available/i);
      expect(process.exitCode).not.toBe(1);
      expect(stderrOutput).toBe("");
    } finally {
      await emptyServer.close();
    }
  });

  // ── T010: AC1 — ASCII header shown after successful catalog fetch ─────────

  it("T010: ASCII header rendered in stdout before any prompts", async () => {
    vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("copilot");
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-01"]);

    const tmpDir = getPath();
    const { stdoutOutput } = await runInteractiveDownload([], tmpDir);

    // renderHeader uses figlet + version line; readCliVersion mock returns "0.1.0"
    // so stdout should contain the mocked version line
    expect(stdoutOutput).toContain("0.1.0");
    // Header must be present (non-empty stdout before any prompt runs)
    expect(stdoutOutput.length).toBeGreaterThan(10);
  });

  // ── T011: AC2 — agent selection step invoked when --agent not provided ────

  it("T011: runInteractiveAgentSelect called without pre-selected agent when --agent not provided", async () => {
    vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("claude");
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-02"]);

    const tmpDir = getPath();
    await runInteractiveDownload([], tmpDir);

    // Agent selection step was invoked with no pre-set agent (undefined)
    expect(vi.mocked(runInteractiveAgentSelect)).toHaveBeenCalledOnce();
    expect(vi.mocked(runInteractiveAgentSelect)).toHaveBeenCalledWith(
      expect.objectContaining({ agent: undefined }),
    );
  });

  // ── T011 corollary: --agent flag skips agent selection prompt ────────────

  it("T011: runInteractiveAgentSelect skips prompt when --agent is provided", async () => {
    vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("roo");
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-01"]);

    const tmpDir = getPath();
    await runInteractiveDownload(["--agent", "roo"], tmpDir);

    // runInteractiveAgentSelect is still called but with agent pre-set
    expect(vi.mocked(runInteractiveAgentSelect)).toHaveBeenCalledWith(
      expect.objectContaining({ agent: "roo" }),
    );
  });

  // ── T012: AC3 — skill list shows all catalog entries ─────────────────────

  it("T012: runSkillSelect called with all 11 catalog entries; multi-select refs preserved", async () => {
    const selectedRefs = ["testorg/skill-01", "testorg/skill-05", "testorg/skill-11"];
    vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("copilot");
    vi.mocked(runSkillSelect).mockResolvedValueOnce(selectedRefs);

    const tmpDir = getPath();
    await runInteractiveDownload([], tmpDir);

    expect(vi.mocked(runSkillSelect)).toHaveBeenCalledOnce();
    // runSkillSelect receives the full catalog from the real registry
    const [catalogEntries] = vi.mocked(runSkillSelect).mock.calls[0];
    expect(catalogEntries.length).toBeGreaterThanOrEqual(10);

    // Process exits cleanly — selections preserved through to review state
    expect(process.exitCode).not.toBe(1);
  });

  // ── T013: AC4 — selections confirmed and advance to review step ──────────

  it("T013: after runSkillSelect returns ≥1 ref, session transitions to review without error", async () => {
    vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("copilot");
    vi.mocked(runInstallTypeSelect).mockResolvedValueOnce(false);
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-03", "testorg/skill-07"]);

    const tmpDir = getPath();
    const { stderrOutput } = await runInteractiveDownload([], tmpDir);

    // No invalid-transition or other error should appear
    expect(stderrOutput).toBe("");
    expect(process.exitCode).not.toBe(1);
    // Both interactive steps were exercised
    expect(vi.mocked(runInteractiveAgentSelect)).toHaveBeenCalledOnce();
    expect(vi.mocked(runSkillSelect)).toHaveBeenCalledOnce();
  });

  // ── Install-type selection step tests ─────────────────────────────────────

  it("T-itype-1: runInstallTypeSelect is called when neither --global nor --output is set", async () => {
    vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("copilot");
    vi.mocked(runInstallTypeSelect).mockResolvedValueOnce(false);
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-01"]);

    const tmpDir = getPath();
    await runInteractiveDownload([], tmpDir);

    expect(vi.mocked(runInstallTypeSelect)).toHaveBeenCalledOnce();
    expect(vi.mocked(runInstallTypeSelect)).toHaveBeenCalledWith(
      expect.objectContaining({ global: undefined }),
    );
  });

  it("T-itype-2: runInstallTypeSelect skips the prompt when --global is provided (called with pre-set value)", async () => {
    vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("copilot");
    vi.mocked(runInstallTypeSelect).mockResolvedValueOnce(true); // --global=true is pre-set
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-01"]);

    const tmpDir = getPath();
    await runInteractiveDownload(["--global"], tmpDir);

    // runInstallTypeSelect is called but with the pre-resolved global=true so it returns without prompting
    expect(vi.mocked(runInstallTypeSelect)).toHaveBeenCalledOnce();
    expect(vi.mocked(runInstallTypeSelect)).toHaveBeenCalledWith(
      expect.objectContaining({ global: true }),
    );
  });

  it("T-itype-3: runInstallTypeSelect is NOT called when --output is provided", async () => {
    vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("copilot");
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-01"]);

    const tmpDir = getPath();
    const customOutput = path.join(tmpDir, "custom-output");
    await runInteractiveDownload(["--output", customOutput], tmpDir);

    expect(vi.mocked(runInstallTypeSelect)).not.toHaveBeenCalled();
  });

  it("T-itype-4: with --agent set but no --global, only runInstallTypeSelect is prompted (agent prompt skipped)", async () => {
    vi.mocked(runInteractiveAgentSelect).mockResolvedValueOnce("roo");
    vi.mocked(runInstallTypeSelect).mockResolvedValueOnce(false);
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-01"]);

    const tmpDir = getPath();
    await runInteractiveDownload(["--agent", "roo"], tmpDir);

    // agent select skips the prompt (returns pre-set value), install type is prompted
    expect(vi.mocked(runInteractiveAgentSelect)).toHaveBeenCalledWith(
      expect.objectContaining({ agent: "roo" }),
    );
    expect(vi.mocked(runInstallTypeSelect)).toHaveBeenCalledOnce();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Phase 4 — User Story 2: Inspect Skill Details Before Choosing
// T019, T020, T021
// ─────────────────────────────────────────────────────────────────────────────

/**
 * US2 tests verify that catalog entries carry the required display metadata
 * (name, version, author, download-count placeholder) and that runReviewStep
 * is called with the correct entries — including descriptions and fallbacks.
 */
describe("skillkit download (interactive mode — US2)", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };
    vi.clearAllMocks();

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");

    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, "skill.json"), "utf8"),
    ) as SkillManifest;

    // Seed two skills: one with a description, one without
    await storage.saveSkill(
      {
        ...rawManifest,
        name: "skill-with-desc",
        organization: "testorg",
        author: "testorg",
        version: "1.2.3",
        description: "A skill that does cool things",
      },
      tarball,
    );
    await storage.saveSkill(
      {
        ...rawManifest,
        name: "skill-no-desc",
        organization: "testorg",
        author: "testorg",
        version: "2.0.0",
        description: "",
      },
      tarball,
    );
    await fs.promises.unlink(tarball);

    process.env.SKILLREG_STORAGE_DIR = storageDir;
    process.env.SKILLREG_TOKEN = "test-token";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = "test-token";

    // Default mocks for interactive prompts
    vi.mocked(runInteractiveAgentSelect).mockResolvedValue("copilot");
    vi.mocked(runInstallTypeSelect).mockResolvedValue(false);
    vi.mocked(runReviewStep).mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await server?.close();
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
    vi.clearAllMocks();
  });

  /** Run `skillkit download [extraArgs...]` and capture stdout/stderr */
  async function runInteractiveDownload(
    extraArgs: string[] = [],
    cwd?: string,
  ): Promise<{ stdoutOutput: string; stderrOutput: string }> {
    let stdoutOutput = "";
    let stderrOutput = "";

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdoutOutput += String(chunk);
      return true;
    });
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderrOutput += String(chunk);
      return true;
    });

    const originalCwd = process.cwd();
    if (cwd) process.chdir(cwd);
    try {
      const program = new Command().exitOverride();
      registerDownload(program);
      await program.parseAsync(["node", "skillkit", "download", ...extraArgs]);
    } finally {
      if (cwd) process.chdir(originalCwd);
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }

    return { stdoutOutput, stderrOutput };
  }

  // ── T019: AC1 — skill list shows name, version, author, download count ─────

  it("T019: catalog entries passed to runSkillSelect contain name, version, author, and actual download count", async () => {
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-with-desc"]);

    const tmpDir = getPath();
    await runInteractiveDownload([], tmpDir);

    expect(vi.mocked(runSkillSelect)).toHaveBeenCalledOnce();
    const [catalogEntries] = vi.mocked(runSkillSelect).mock.calls[0];

    // All returned entries must carry the required display fields
    for (const entry of catalogEntries) {
      expect(entry).toHaveProperty("ref");
      expect(entry).toHaveProperty("name");
      expect(entry).toHaveProperty("author");
      expect(entry).toHaveProperty("latestVersion");
      expect(typeof entry.downloadCountDisplay).toBe("string");
    }

    // Spot-check the seeded skill
    const withDesc = catalogEntries.find((e) => e.ref === "testorg/skill-with-desc");
    expect(withDesc).toBeDefined();
    expect(withDesc!.latestVersion).toBe("1.2.3");
    expect(withDesc!.author).toBe("testorg");
    // Skills with no downloads should show "0" (the actual count from the registry)
    expect(withDesc!.downloadCountDisplay).toBe("0");
  });

  // ── T020: AC2 — review step shows description for selected skills ──────────

  it("T020: runReviewStep called after runSkillSelect with entries carrying descriptions", async () => {
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-with-desc"]);

    const tmpDir = getPath();
    const { stderrOutput } = await runInteractiveDownload([], tmpDir);

    expect(stderrOutput).toBe("");
    expect(process.exitCode).not.toBe(1);

    // runReviewStep must have been called
    expect(vi.mocked(runReviewStep)).toHaveBeenCalledOnce();

    // The entry passed to runReviewStep must have a non-empty description
    const [reviewEntries] = vi.mocked(runReviewStep).mock.calls[0];
    expect(reviewEntries.length).toBeGreaterThan(0);
    for (const entry of reviewEntries) {
      expect(typeof entry.description).toBe("string");
      expect(entry.description.length).toBeGreaterThan(0);
    }

    // The description for the seeded skill must match what was stored
    const entry = reviewEntries.find((e) => e.ref === "testorg/skill-with-desc");
    expect(entry).toBeDefined();
    expect(entry!.description).toBe("A skill that does cool things");
  });

  // ── T021: AC3 — fallback shown when description absent ────────────────────

  it("T021: skill with empty description receives fallback string in catalog entry", async () => {
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-no-desc"]);

    const tmpDir = getPath();
    const { stderrOutput } = await runInteractiveDownload([], tmpDir);

    expect(stderrOutput).toBe("");
    expect(process.exitCode).not.toBe(1);

    expect(vi.mocked(runReviewStep)).toHaveBeenCalledOnce();
    const [reviewEntries] = vi.mocked(runReviewStep).mock.calls[0];

    const noDesc = reviewEntries.find((e) => e.ref === "testorg/skill-no-desc");
    expect(noDesc).toBeDefined();
    // Description must be a non-empty fallback string, NOT the empty original
    expect(noDesc!.description).toBeTruthy();
    expect(noDesc!.description).not.toBe("");
    // Should contain a human-readable fallback phrase
    expect(noDesc!.description).toMatch(/no description/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Phase 5 — User Story 3: Confirm Selected Skills Before Installation
// T026, T027, T028, T029, T030, T031, T032, T032b
// ─────────────────────────────────────────────────────────────────────────────

/**
 * US3 tests verify the confirmation step, installation execution, cancel path,
 * per-skill outcome reporting, and edge-case guards.
 *
 * interactive-flow.ts is fully mocked — no real TUI opens.
 * The real registry server is started and seeded per test run.
 */
describe("skillkit download (interactive mode — US3)", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };
    vi.clearAllMocks();

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");

    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, "skill.json"), "utf8"),
    ) as SkillManifest;

    // Seed two skills
    await storage.saveSkill(
      {
        ...rawManifest,
        name: "skill-a",
        organization: "testorg",
        author: "testorg",
        version: "1.0.0",
        description: "Skill A description",
      },
      tarball,
    );
    await storage.saveSkill(
      {
        ...rawManifest,
        name: "skill-b",
        organization: "testorg",
        author: "testorg",
        version: "1.0.0",
        description: "Skill B description",
      },
      tarball,
    );
    await fs.promises.unlink(tarball);

    process.env.SKILLREG_STORAGE_DIR = storageDir;
    process.env.SKILLREG_TOKEN = "test-token";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = "test-token";

    // Default mocks for phases 1-4
    vi.mocked(runInteractiveAgentSelect).mockResolvedValue("copilot");
    vi.mocked(runInstallTypeSelect).mockResolvedValue(false);
    vi.mocked(runSkillSelect).mockResolvedValue(["testorg/skill-a"]);
    vi.mocked(runReviewStep).mockResolvedValue(undefined);
    vi.mocked(runConfirmStep).mockResolvedValue(true);
    vi.mocked(installSelectedSkills).mockResolvedValue([
      { ref: "testorg/skill-a", success: true, version: "1.0.0", installDir: "/fake/path" },
    ]);
    vi.mocked(reportOutcomes).mockImplementation(() => {});
  });

  afterEach(async () => {
    await server?.close();
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
    vi.clearAllMocks();
  });

  async function runInteractiveDownload(
    extraArgs: string[] = [],
    cwd?: string,
  ): Promise<{ stdoutOutput: string; stderrOutput: string }> {
    let stdoutOutput = "";
    let stderrOutput = "";
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdoutOutput += String(chunk);
      return true;
    });
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderrOutput += String(chunk);
      return true;
    });
    const originalCwd = process.cwd();
    if (cwd) process.chdir(cwd);
    try {
      const program = new Command().exitOverride();
      registerDownload(program);
      await program.parseAsync(["node", "skillkit", "download", ...extraArgs]);
    } finally {
      if (cwd) process.chdir(originalCwd);
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }
    return { stdoutOutput, stderrOutput };
  }

  // T026: AC1 — confirmation summary shows agent + selected skills
  it("T026: runConfirmStep called with session containing agent + selectedSkillRefs", async () => {
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-a", "testorg/skill-b"]);
    vi.mocked(runConfirmStep).mockResolvedValueOnce(true);
    vi.mocked(installSelectedSkills).mockResolvedValueOnce([
      { ref: "testorg/skill-a", success: true, version: "1.0.0", installDir: "/fake/a" },
      { ref: "testorg/skill-b", success: true, version: "1.0.0", installDir: "/fake/b" },
    ]);

    const tmpDir = getPath();
    const { stderrOutput } = await runInteractiveDownload([], tmpDir);

    expect(stderrOutput).toBe("");
    expect(process.exitCode).not.toBe(1);
    expect(vi.mocked(runConfirmStep)).toHaveBeenCalledOnce();
    const [session, entries] = vi.mocked(runConfirmStep).mock.calls[0];
    expect(session.agent).toBe("copilot");
    expect(session.selectedSkillRefs).toContain("testorg/skill-a");
    expect(session.selectedSkillRefs).toContain("testorg/skill-b");
    expect(entries.length).toBe(2);
  });

  // T027: AC2 — confirmation installs exactly the listed skills
  it("T027: when confirmed, installSelectedSkills + reportOutcomes are called", async () => {
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-a", "testorg/skill-b"]);
    vi.mocked(runConfirmStep).mockResolvedValueOnce(true);
    const outcomes = [
      { ref: "testorg/skill-a", success: true, version: "1.0.0", installDir: "/fake/a" },
      { ref: "testorg/skill-b", success: true, version: "1.0.0", installDir: "/fake/b" },
    ];
    vi.mocked(installSelectedSkills).mockResolvedValueOnce(outcomes);

    const tmpDir = getPath();
    await runInteractiveDownload([], tmpDir);

    expect(vi.mocked(installSelectedSkills)).toHaveBeenCalledOnce();
    const [session, entries] = vi.mocked(installSelectedSkills).mock.calls[0];
    expect(session.selectedSkillRefs).toHaveLength(2);
    expect(entries).toHaveLength(2);
    expect(vi.mocked(reportOutcomes)).toHaveBeenCalledOnce();
    expect(vi.mocked(reportOutcomes)).toHaveBeenCalledWith(outcomes);
  });

  // T028: AC3 — cancel exits without any installation
  it("T028: user cancels → no install, exit code 0", async () => {
    vi.mocked(runConfirmStep).mockResolvedValueOnce(false);

    const tmpDir = getPath();
    const { stderrOutput } = await runInteractiveDownload([], tmpDir);

    expect(vi.mocked(installSelectedSkills)).not.toHaveBeenCalled();
    expect(vi.mocked(reportOutcomes)).not.toHaveBeenCalled();
    expect(stderrOutput).toBe("");
    expect(process.exitCode).not.toBe(1);
  });

  // T029: Edge — already-installed skill reflected in confirm entries
  it("T029: already-installed skill passed to runConfirmStep with isInstalled=true", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, ".github", "skills");
    await fs.promises.mkdir(skillsBase, { recursive: true });
    await fs.promises.writeFile(
      path.join(skillsBase, ".skillkit-meta.json"),
      JSON.stringify({
        version: 1,
        skills: {
          "skill-a": {
            ref: "testorg/skill-a",
            version: "1.0.0",
            installedAt: new Date().toISOString(),
          },
        },
      }),
    );

    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-a"]);
    vi.mocked(runConfirmStep).mockResolvedValueOnce(true);
    vi.mocked(installSelectedSkills).mockResolvedValueOnce([
      { ref: "testorg/skill-a", success: true, version: "1.0.0", installDir: "/fake/a" },
    ]);

    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      const program = new Command().exitOverride();
      registerDownload(program);
      await program.parseAsync(["node", "skillkit", "download"]);
    } finally {
      process.chdir(originalCwd);
    }

    expect(vi.mocked(runConfirmStep)).toHaveBeenCalledOnce();
    const [, entries] = vi.mocked(runConfirmStep).mock.calls[0];
    const skillA = entries.find((e) => e.ref === "testorg/skill-a");
    expect(skillA).toBeDefined();
    expect(skillA!.isInstalled).toBe(true);
  });

  // T030: Edge — partial install failure
  it("T030: partial failure → reportOutcomes called with mixed results, exit code 1", async () => {
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-a", "testorg/skill-b"]);
    vi.mocked(runConfirmStep).mockResolvedValueOnce(true);
    const outcomes = [
      { ref: "testorg/skill-a", success: true, version: "1.0.0", installDir: "/fake/a" },
      { ref: "testorg/skill-b", success: false, error: "download failed", version: "1.0.0" },
    ];
    vi.mocked(installSelectedSkills).mockResolvedValueOnce(outcomes);
    vi.mocked(reportOutcomes).mockImplementationOnce((outs) => {
      if (outs.some((o) => !o.success)) process.exitCode = 1;
    });

    const tmpDir = getPath();
    await runInteractiveDownload([], tmpDir);

    expect(vi.mocked(reportOutcomes)).toHaveBeenCalledWith(outcomes);
    expect(process.exitCode).toBe(1);
  });

  // T031: Edge — empty selection blocked before confirm
  it("T031: runSkillSelect returning [] causes error before confirm", async () => {
    vi.mocked(runSkillSelect).mockResolvedValueOnce([]);

    const tmpDir = getPath();
    const { stderrOutput } = await runInteractiveDownload([], tmpDir);

    expect(vi.mocked(runConfirmStep)).not.toHaveBeenCalled();
    expect(vi.mocked(installSelectedSkills)).not.toHaveBeenCalled();
    const hasError = stderrOutput.length > 0 || process.exitCode === 1;
    expect(hasError).toBe(true);
  });

  // T032: Edge — registry unreachable exits before TUI
  it("T032: registry unreachable → exit code 1, no TUI", async () => {
    process.env.SKILLKIT_REGISTRY = "http://127.0.0.1:19999";

    const tmpDir = getPath();
    const { stderrOutput } = await runInteractiveDownload([], tmpDir);

    expect(process.exitCode).toBe(1);
    expect(stderrOutput.length).toBeGreaterThan(0);
    expect(vi.mocked(runInteractiveAgentSelect)).not.toHaveBeenCalled();
    expect(vi.mocked(runSkillSelect)).not.toHaveBeenCalled();
  });

  // T032b: Edge — SIGINT mid-selection exits cleanly
  it("T032b: ExitPromptError exits with code 0 and no stacktrace", async () => {
    // Simulate @inquirer/prompts ExitPromptError via duck-typing (name-based check)
    // so the test doesn't need a direct import of @inquirer/prompts.
    const exitErr = new Error("User force closed the prompt with 0");
    exitErr.name = "ExitPromptError";
    vi.mocked(runSkillSelect).mockRejectedValueOnce(exitErr);

    const tmpDir = getPath();
    const { stderrOutput } = await runInteractiveDownload([], tmpDir);

    expect(process.exitCode).not.toBe(1);
    expect(stderrOutput).not.toMatch(/ExitPromptError|at Object\.|at async/);
    expect(vi.mocked(installSelectedSkills)).not.toHaveBeenCalled();
  });

  // ── T039a: Edge — --force flag in interactive mode forces reinstall ────────

  it("T039a: --force flag passes force:true to installSelectedSkills in interactive mode", async () => {
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-a"]);
    vi.mocked(runConfirmStep).mockResolvedValueOnce(true);
    vi.mocked(installSelectedSkills).mockResolvedValueOnce([
      { ref: "testorg/skill-a", success: true, version: "1.0.0", installDir: "/fake/a" },
    ]);

    const tmpDir = getPath();
    await runInteractiveDownload(["--force"], tmpDir);

    expect(vi.mocked(installSelectedSkills)).toHaveBeenCalledOnce();
    const [, , installOpts] = vi.mocked(installSelectedSkills).mock.calls[0];
    expect(installOpts.force).toBe(true);
  });

  // ── T039b: Edge — --output override respected in interactive install path ──

  it("T039b: --output path used as skillsBase in interactive install", async () => {
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-a"]);
    vi.mocked(runConfirmStep).mockResolvedValueOnce(true);
    vi.mocked(installSelectedSkills).mockResolvedValueOnce([
      { ref: "testorg/skill-a", success: true, version: "1.0.0", installDir: "/fake/a" },
    ]);

    const tmpDir = getPath();
    const customOutput = path.join(tmpDir, "my-custom-skills");

    // No cwd needed — --output is absolute; registry env is already set
    await runInteractiveDownload(["--output", customOutput]);

    expect(vi.mocked(installSelectedSkills)).toHaveBeenCalledOnce();
    const [, , installOpts] = vi.mocked(installSelectedSkills).mock.calls[0];
    expect(installOpts.skillsBase).toBe(customOutput);
  });

  // ── T020: US3 — interactive mode includes local skills from skills.local/ ──

  it("T020-AC1: local skills appear in runSkillSelect catalog with source=local", async () => {
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-a"]);
    vi.mocked(runConfirmStep).mockResolvedValueOnce(true);
    vi.mocked(installSelectedSkills).mockResolvedValueOnce([
      { ref: "testorg/skill-a", success: true, version: "1.0.0", installDir: "/fake/a" },
    ]);

    const tmpDir = getPath();
    // Create skills.local/local-only-tool/ in tmpDir (the cwd for the run)
    const localSkillDir = path.join(tmpDir, "skills.local", "local-only-tool");
    await fs.promises.mkdir(localSkillDir, { recursive: true });
    await fs.promises.writeFile(
      path.join(localSkillDir, "SKILL.md"),
      `---
name: local-only-tool
description: "A local tool"
license: "MIT"
metadata:
  organization: local
  author: "local"
  version: "1.0.0"
  tags: []
---

# Local Only Tool
`,
    );

    await runInteractiveDownload([], tmpDir);

    expect(vi.mocked(runSkillSelect)).toHaveBeenCalledOnce();
    const [catalogEntries] = vi.mocked(runSkillSelect).mock.calls[0];

    // Local skill must appear
    const localEntry = catalogEntries.find((e) => e.name === "local-only-tool");
    expect(localEntry).toBeDefined();
    expect(localEntry!.source).toBe("local");
    expect(localEntry!.localPath).toBe("skills.local/local-only-tool");
  });

  it("T020-AC3: same-name skill: only local entry shown, registry dedup works", async () => {
    // skill-a is seeded in the registry as "testorg/skill-a"
    // If we create skills.local/skill-a/, the registry "skill-a" should be deduped
    vi.mocked(runSkillSelect).mockResolvedValueOnce(["testorg/skill-a"]);
    vi.mocked(runConfirmStep).mockResolvedValueOnce(true);
    vi.mocked(installSelectedSkills).mockResolvedValueOnce([
      { ref: "testorg/skill-a", success: true, version: "1.0.0", installDir: "/fake/a" },
    ]);

    const tmpDir = getPath();
    const localSkillDir = path.join(tmpDir, "skills.local", "skill-a");
    await fs.promises.mkdir(localSkillDir, { recursive: true });
    await fs.promises.writeFile(
      path.join(localSkillDir, "SKILL.md"),
      `---
name: skill-a
description: "Local version of skill-a"
license: "MIT"
metadata:
  organization: local
  author: "local"
  version: "0.9.0"
  tags: []
---

# Skill A
`,
    );

    await runInteractiveDownload([], tmpDir);

    const [catalogEntries] = vi.mocked(runSkillSelect).mock.calls[0];
    // Local entry should be present with source=local
    const localEntry = catalogEntries.find((e) => e.name === "skill-a" && e.source === "local");
    expect(localEntry).toBeDefined();
    // No registry entry for skill-a should remain (dedup)
    const registryEntry = catalogEntries.find(
      (e) => e.ref === "testorg/skill-a" && e.source === "registry",
    );
    expect(registryEntry).toBeUndefined();
  });
});

// ── T015: User Story 2 — skillkit download <name> from skills.local/ ─────────

describe("skillkit download — skills.local/ support (T015)", () => {
  const { getPath } = useTempDir();
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(() => {
    envBackup = { ...process.env };
    process.env.SKILLKIT_REGISTRY = "http://localhost:1"; // unreachable registry
    process.env.SKILLKIT_TOKEN = "test-token";
  });

  afterEach(async () => {
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
  });

  async function runDownload(
    args: string[],
    cwd?: string,
  ): Promise<{ stdout: string; stderr: string }> {
    let stdout = "";
    let stderr = "";
    const originalCwd = process.cwd();
    const originalStdoutWrite = process.stdout.write.bind(process.stdout);
    const originalStderrWrite = process.stderr.write.bind(process.stderr);

    function forwardWrite(
      write: typeof process.stdout.write,
      chunk: Parameters<typeof process.stdout.write>[0],
      encoding?: BufferEncoding | ((error?: Error | null) => void),
      callback?: (error?: Error | null) => void,
    ): boolean {
      if (typeof encoding === "function") {
        return write(chunk, encoding);
      }
      return write(chunk, encoding, callback);
    }

    process.stdout.write = ((chunk, encoding, callback) => {
      stdout += String(chunk);
      return forwardWrite(originalStdoutWrite, chunk, encoding, callback);
    }) as typeof process.stdout.write;
    process.stderr.write = ((chunk, encoding, callback) => {
      stderr += String(chunk);
      return forwardWrite(originalStderrWrite, chunk, encoding, callback);
    }) as typeof process.stderr.write;

    if (cwd) process.chdir(cwd);
    try {
      const program = new Command().exitOverride();
      registerDownload(program);
      await program.parseAsync(["node", "skillkit", ...args]);
      await new Promise<void>((resolve) => setImmediate(resolve));
    } finally {
      process.stdout.write = originalStdoutWrite;
      process.stderr.write = originalStderrWrite;
      if (cwd) process.chdir(originalCwd);
    }

    return { stdout, stderr };
  }

  /**
   * Set up a project dir with skills.local/<name>/ containing skill fixture files.
   */
  async function setupProjectWithLocalSkill(
    tmpDir: string,
    skillName: string,
    extraFiles: Record<string, string> = {},
  ): Promise<string> {
    const skillDir = path.join(tmpDir, "skills.local", skillName);
    await fs.promises.mkdir(skillDir, { recursive: true });
    // Write SKILL.md with proper YAML frontmatter (replaces skill.json)
    const skillMdContent = `---
name: ${skillName}
description: "Local ${skillName} skill"
license: "MIT"
metadata:
  organization: local
  author: "local"
  version: "1.0.0"
  tags:
    - "local"
---

# ${skillName}

Local skill for testing.
`;
    await fs.promises.writeFile(path.join(skillDir, "SKILL.md"), skillMdContent);
    // Write extra content files (can override SKILL.md if needed)
    for (const [filename, content] of Object.entries(extraFiles)) {
      await fs.promises.writeFile(path.join(skillDir, filename), content);
    }
    return skillDir;
  }

  it("T015-AC1: copies files to agent install path, skill.json NOT copied", async () => {
    const tmpDir = getPath();
    await setupProjectWithLocalSkill(tmpDir, "my-tool", {
      "SKILL.md": `---
name: my-tool
description: "My Tool for testing"
license: "MIT"
metadata:
  organization: local
  author: "local"
  version: "1.0.0"
  tags: []
---

# My Tool
`,
      "helper.sh": "#!/bin/bash\necho hi\n",
    });

    const { stdout } = await runDownload(["download", "my-tool", "--agent", "copilot"], tmpDir);

    const installDir = path.join(tmpDir, ".github", "skills", "my-tool");
    // Content files were copied
    expect(stdout).toMatch(/Installed.*my-tool/i);
    const skillMdExists = await fs.promises
      .access(path.join(installDir, "SKILL.md"))
      .then(() => true)
      .catch(() => false);
    expect(skillMdExists).toBe(true);
    const helperExists = await fs.promises
      .access(path.join(installDir, "helper.sh"))
      .then(() => true)
      .catch(() => false);
    expect(helperExists).toBe(true);
    // skill.json must NOT be in the install dir (FR-007)
    const skillJsonExists = await fs.promises
      .access(path.join(installDir, "skill.json"))
      .then(() => true)
      .catch(() => false);
    expect(skillJsonExists).toBe(false);
  });

  it("T015-AC3: --agent claude installs to .claude/skills/<name>/", async () => {
    const tmpDir = getPath();
    await setupProjectWithLocalSkill(tmpDir, "my-tool");

    await runDownload(["download", "my-tool", "--agent", "claude"], tmpDir);

    const installDir = path.join(tmpDir, ".claude", "skills", "my-tool");
    const skillMdExists = await fs.promises
      .access(path.join(installDir, "SKILL.md"))
      .then(() => true)
      .catch(() => false);
    expect(skillMdExists).toBe(true);
  });

  it("T015-AC4: already installed without --force → 'already installed' message, exit 0", async () => {
    const tmpDir = getPath();
    await setupProjectWithLocalSkill(tmpDir, "my-tool");

    // First install
    await runDownload(["download", "my-tool", "--agent", "copilot"], tmpDir);

    // Second install without --force
    const { stdout } = await runDownload(["download", "my-tool", "--agent", "copilot"], tmpDir);
    expect(stdout).toMatch(/already installed/i);
    expect(process.exitCode).toBeFalsy();
  });

  it("T015-AC4b: --force clears target dir before copy", async () => {
    const tmpDir = getPath();
    await setupProjectWithLocalSkill(tmpDir, "my-tool");

    // First install
    await runDownload(["download", "my-tool", "--agent", "copilot"], tmpDir);

    // Modify local skill SKILL.md with different content (valid frontmatter)
    await fs.promises.writeFile(
      path.join(tmpDir, "skills.local", "my-tool", "SKILL.md"),
      '---\nname: my-tool\ndescription: "Updated local skill"\nlicense: "MIT"\nmetadata:\n  organization: local\n  author: "local"\n  version: "2.0.0"\n  tags: ["local"]\n---\n\n# my-tool v2\n\nUpdated content.\n',
    );

    // Reinstall with --force
    await runDownload(["download", "my-tool", "--agent", "copilot", "--force"], tmpDir);

    const content = await fs.promises.readFile(
      path.join(tmpDir, ".github", "skills", "my-tool", "SKILL.md"),
      "utf8",
    );
    // Should contain the updated content, not the original
    expect(content).toContain("v2");
    expect(content).toContain("Updated content");
  });

  it("T015-AC5: skill not found locally or in registry → non-zero exit + error message", async () => {
    const tmpDir = getPath();
    // No skills.local/ at all
    const { stderr } = await runDownload(["download", "nonexistent-skill"], tmpDir);
    expect(stderr).toMatch(/not found/i);
    expect(process.exitCode).toBe(1);
  });

  it("T015-AC1b: MetaEntry records source=local + localPath in .skillkit-meta.json (FR-009)", async () => {
    const tmpDir = getPath();
    await setupProjectWithLocalSkill(tmpDir, "my-tool");

    await runDownload(["download", "my-tool", "--agent", "copilot"], tmpDir);

    const metaPath = path.join(tmpDir, ".github", "skills", ".skillkit-meta.json");
    const store = JSON.parse(await fs.promises.readFile(metaPath, "utf8")) as {
      skills: Record<string, { source?: string; localPath?: string }>;
    };
    expect(store.skills["my-tool"]).toBeDefined();
    expect(store.skills["my-tool"].source).toBe("local");
    expect(store.skills["my-tool"].localPath).toBe("skills.local/my-tool");
  });

  it("T015-FR-007: explicit assertion that skill.json absent from install dir", async () => {
    const tmpDir = getPath();
    await setupProjectWithLocalSkill(tmpDir, "my-tool");

    await runDownload(["download", "my-tool", "--agent", "copilot"], tmpDir);

    const skillJsonPath = path.join(tmpDir, ".github", "skills", "my-tool", "skill.json");
    const exists = await fs.promises
      .access(skillJsonPath)
      .then(() => true)
      .catch(() => false);
    expect(exists).toBe(false);
  });
});
