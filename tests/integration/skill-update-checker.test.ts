import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { inferInstallArgs } from "../../cli/src/lib/agent-paths.js";
import { writeMeta } from "../../cli/src/lib/meta-store.js";
import { useTempDir } from "../helpers/fixtures.js";
import * as configFile from "../../cli/src/lib/config-file.js";
import type { CliConfig } from "../../cli/src/types/index.js";
import { checkForSkillUpdates } from "../../cli/src/lib/skill-update-checker.js";

// ---------------------------------------------------------------------------
// inferInstallArgs
// ---------------------------------------------------------------------------

describe("inferInstallArgs", () => {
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

  it("project-local DSH path → --agent dsh", () => {
    const skillsBase = path.join(process.cwd(), ".agents", "skills");
    expect(inferInstallArgs(skillsBase)).toBe("--agent dsh");
  });

  it("global DSH path defaults to ~/.dsh/skills → --global --agent dsh", () => {
    const previous = process.env.DSH_HOME;
    delete process.env.DSH_HOME;
    try {
      const skillsBase = path.join(os.homedir(), ".dsh", "skills");
      expect(inferInstallArgs(skillsBase)).toBe("--global --agent dsh");
    } finally {
      if (previous !== undefined) process.env.DSH_HOME = previous;
    }
  });

  it("global DSH path honours DSH_HOME → --global --agent dsh", () => {
    const previous = process.env.DSH_HOME;
    process.env.DSH_HOME = "/tmp/custom-dsh-home";
    try {
      const skillsBase = path.join("/tmp/custom-dsh-home", "skills");
      expect(inferInstallArgs(skillsBase)).toBe("--global --agent dsh");
    } finally {
      if (previous === undefined) delete process.env.DSH_HOME;
      else process.env.DSH_HOME = previous;
    }
  });
});

// ---------------------------------------------------------------------------
// checkForSkillUpdates
// ---------------------------------------------------------------------------

/** Build a valid registry response body for GET /skills/:author/:name */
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

/** Mock readConfig to return a fixed registry + checkUpdates value. */
function mockConfig(registry: string, checkUpdates = true) {
  vi.spyOn(configFile, "readConfig").mockResolvedValue({
    checkUpdates,
    token: "",
    registry,
    releaseToken: "",
    updateProtocol: "github-release",
    cooldownEnabled: true,
    cooldownFailureThreshold: 3,
    cooldownDurationMs: 24 * 60 * 60 * 1000,
    env: {},
  } satisfies Required<CliConfig>);
}

describe("checkForSkillUpdates", () => {
  const { getPath } = useTempDir();
  const originalHome = process.env.HOME;
  const originalDshHome = process.env.DSH_HOME;

  beforeEach(() => {
    // Point the home-directory install locations at an empty directory so a
    // developer's real globally installed skills never leak into these tests.
    const emptyHome = getPath();
    process.env.HOME = emptyHome;
    process.env.DSH_HOME = path.join(emptyHome, ".dsh");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    process.exitCode = undefined;
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    if (originalDshHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = originalDshHome;
  });

  it("AC1: prints update notice for outdated skill in project-local location", async () => {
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
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(makeVersionsResponse(["1.2.0", "1.0.0"]))),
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

  it("AC-dsh: scans the DSH project-local skills path and emits --agent dsh", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, ".agents", "skills");
    await writeMeta(skillsBase, {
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
      vi.fn().mockImplementation(() => Promise.resolve(makeVersionsResponse(["2.0.0", "1.0.0"]))),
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
    expect(output).toContain("--agent dsh");
    expect(output).not.toContain("--agent copilot");
  });

  it("AC2: global install path shows --global --agent in update command", () => {
    // inferInstallArgs integration: verify global copilot path maps to --global --agent copilot
    const globalCopilotPath = path.join(os.homedir(), ".copilot", "skills");
    expect(inferInstallArgs(globalCopilotPath)).toBe("--global --agent copilot");
  });

  it("AC3: no output when all skills are already at latest version", async () => {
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
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(makeVersionsResponse(["1.2.0"]))),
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

    expect(stderrChunks.join("")).not.toContain("Skill updates available");
  });

  it("AC4: local skills (source=local) are skipped entirely", async () => {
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

    // fetch should never be called — the only skill is local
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

  it("AC6: multiple install locations produce separate update lines", async () => {
    const tmpDir = getPath();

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
      vi.fn().mockImplementation(() => Promise.resolve(makeVersionsResponse(["2.0.0", "1.0.0"]))),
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
    const matches = output.match(/skillkit download foo\/bar/g);
    expect(matches).toHaveLength(2);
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

  it("no crash when no locations have meta files", async () => {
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
});
