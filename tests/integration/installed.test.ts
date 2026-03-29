import path from "node:path";
import { describe, it, expect, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerInstalled } from "../../cli/src/commands/installed.js";
import { writeMeta } from "../../cli/src/lib/meta-store.js";
import { useTempDir } from "../helpers/fixtures.js";

/**
 * User Story — Query locally installed skills
 * Acceptance Criteria: AC1–AC4
 */
describe("skillkit installed", () => {
  const { getPath } = useTempDir();

  async function runInstalled(args: string[]): Promise<string> {
    let output = "";
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      output += String(chunk);
      return true;
    });
    const program = new Command().exitOverride();
    registerInstalled(program);
    try {
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      spy.mockRestore();
    }
    return output;
  }

  afterEach(() => {
    process.exitCode = undefined;
  });

  it("AC1: lists all installed skills from .skillkit-meta.json", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, ".github", "skills");
    await writeMeta(skillsBase, {
      version: 1,
      skills: {
        "mcp-builder": {
          ref: "anthropics/mcp-builder",
          version: "1.2.0",
          installedAt: "2026-03-24T12:00:00.000Z",
        },
        "skill-creator": {
          ref: "zlink/skill-creator",
          version: "0.3.1",
          installedAt: "2026-03-24T13:00:00.000Z",
        },
      },
    });

    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    let output: string;
    try {
      output = await runInstalled(["installed", "--agent", "copilot"]);
    } finally {
      process.chdir(originalCwd);
    }

    expect(output).toMatch(/mcp-builder/);
    expect(output).toMatch(/1\.2\.0/);
    expect(output).toMatch(/anthropics\/mcp-builder/);
    expect(output).toMatch(/skill-creator/);
    expect(output).toMatch(/0\.3\.1/);
  });

  it("AC2: --agent claude reads from .claude/skills/.skillkit-meta.json", async () => {
    const tmpDir = getPath();
    const skillsBase = path.join(tmpDir, ".claude", "skills");
    await writeMeta(skillsBase, {
      version: 1,
      skills: {
        "claude-skill": {
          ref: "anthropics/claude-skill",
          version: "2.0.0",
          installedAt: "2026-03-24T10:00:00.000Z",
        },
      },
    });

    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    let output: string;
    try {
      output = await runInstalled(["installed", "--agent", "claude"]);
    } finally {
      process.chdir(originalCwd);
    }

    expect(output).toMatch(/claude-skill/);
    expect(output).toMatch(/2\.0\.0/);
  });

  it("AC3: --output reads from the specified directory", async () => {
    const tmpDir = getPath();
    const customBase = path.join(tmpDir, "my-skills");
    await writeMeta(customBase, {
      version: 1,
      skills: {
        "custom-skill": {
          ref: "org/custom-skill",
          version: "3.0.0",
          installedAt: "2026-03-24T09:00:00.000Z",
        },
      },
    });

    const output = await runInstalled(["installed", "--output", customBase]);

    expect(output).toMatch(/custom-skill/);
    expect(output).toMatch(/3\.0\.0/);
    expect(output).toMatch(/org\/custom-skill/);
  });

  it("AC4: shows friendly message when no meta file exists", async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    let output: string;
    try {
      output = await runInstalled(["installed", "--agent", "copilot"]);
    } finally {
      process.chdir(originalCwd);
    }

    expect(output).toMatch(/no skills installed/i);
    expect(process.exitCode).toBeUndefined();
  });

  it("AC5: --global reads from the global agent home-directory skills path", async () => {
    const tmpDir = getPath();
    const globalBase = path.join(tmpDir, "global-skills");
    await writeMeta(globalBase, {
      version: 1,
      skills: {
        "global-skill": {
          ref: "org/global-skill",
          version: "4.0.0",
          installedAt: "2026-03-29T08:00:00.000Z",
        },
      },
    });

    const output = await runInstalled(["installed", "--output", globalBase, "--global"]);

    expect(output).toMatch(/global-skill/);
    expect(output).toMatch(/4\.0\.0/);
    expect(output).toMatch(/org\/global-skill/);
  });

  it("AC6: --agent costrict reads from .roo/skills (costrict is an alias for roo)", async () => {
    const tmpDir = getPath();
    // costrict reuses roo's path (.roo/skills)
    const skillsBase = path.join(tmpDir, ".roo", "skills");
    await writeMeta(skillsBase, {
      version: 1,
      skills: {
        "costrict-skill": {
          ref: "org/costrict-skill",
          version: "1.0.0",
          installedAt: "2026-03-29T08:00:00.000Z",
        },
      },
    });

    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    let output: string;
    try {
      output = await runInstalled(["installed", "--agent", "costrict"]);
    } finally {
      process.chdir(originalCwd);
    }

    expect(output).toMatch(/costrict-skill/);
    expect(output).toMatch(/1\.0\.0/);
    expect(output).toMatch(/org\/costrict-skill/);
  });
});
