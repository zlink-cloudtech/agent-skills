import path from "node:path";
import fs from "node:fs";
import * as yaml from "js-yaml";
import readline from "node:readline";
import { describe, it, expect, vi, afterEach } from "vitest";
import { Command } from "commander";
import { registerInit } from "../../cli/src/commands/init.js";
import { useTempDir } from "../helpers/fixtures.js";

function parseFrontmatter(content: string): Record<string, unknown> {
  const match = content.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) return {};
  return (yaml.load(match[1]) as Record<string, unknown> | null) ?? {};
}

/**
 * User Story 4 — Initialize a new skill project
 * Acceptance Criteria: spec-init.md User Story 4 (AC 1–3)
 */
describe("skillkit init", () => {
  const { getPath } = useTempDir();

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  async function runInit(args: string[]): Promise<void> {
    const program = new Command().exitOverride();
    registerInit(program);
    await program.parseAsync(["node", "skillkit", ...args]);
  }

  it("AC1: creates directory with SKILL.md when target does not exist", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "my-new-skill");

    await runInit(["init", skillDir]);

    await expect(fs.promises.access(path.join(skillDir, "SKILL.md"))).resolves.toBeUndefined();
  });

  it("AC1b: creates just the SKILL.md scaffold", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "my-new-skill-no-md");

    await runInit(["init", skillDir]);

    await expect(fs.promises.readdir(skillDir)).resolves.toEqual(["SKILL.md"]);
  });

  it("AC2: SKILL.md contains required placeholder fields with version 0.1.0", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "my-skill");

    await runInit(["init", skillDir]);

    const raw = await fs.promises.readFile(path.join(skillDir, "SKILL.md"), "utf8");
    const manifest = parseFrontmatter(raw) as Record<string, unknown>;

    expect(manifest).toHaveProperty("name");
    expect(typeof manifest.name).toBe("string");
    expect(manifest).toHaveProperty("description");
    expect(manifest.license).toBe("MIT");

    const metadata = manifest.metadata as Record<string, unknown>;
    expect(metadata.version).toBe("0.1.0");
    expect(metadata.organization).toBe("<organization>");
    expect(metadata).toHaveProperty("author");
    expect(metadata.tags).toEqual([]);
    expect(typeof metadata.homepage).toBe("string");
  });

  it("AC2b: keeps only name, description, license and metadata at the top level", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "canonical-skill");

    await runInit(["init", skillDir]);

    const raw = await fs.promises.readFile(path.join(skillDir, "SKILL.md"), "utf8");
    const manifest = parseFrontmatter(raw) as Record<string, unknown>;

    expect(Object.keys(manifest).sort()).toEqual(
      ["description", "license", "metadata", "name"].sort(),
    );
  });

  it("AC4: SKILL.md scaffolded by init has draft: true", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "draft-skill");

    await runInit(["init", skillDir]);

    const raw = await fs.promises.readFile(path.join(skillDir, "SKILL.md"), "utf8");
    const manifest = parseFrontmatter(raw) as Record<string, unknown>;

    expect((manifest.metadata as Record<string, unknown>).draft).toBe(true);
  });

  it("AC3: prompts for confirmation when SKILL.md already exists and user declines (default)", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "existing-skill");

    // Create target dir with an existing SKILL.md
    await fs.promises.mkdir(skillDir, { recursive: true });
    await fs.promises.writeFile(path.join(skillDir, "SKILL.md"), "---\nname: existing\n---\n");

    // Simulate user answering '' (default - no overwrite)
    const mockRl = {
      question: vi.fn((_prompt: string, cb: (answer: string) => void) => cb("")),
      close: vi.fn(),
    };
    vi.spyOn(readline, "createInterface").mockReturnValue(mockRl as unknown as readline.Interface);

    await runInit(["init", skillDir]);

    // SKILL.md should NOT have been overwritten (user declined)
    const raw = await fs.promises.readFile(path.join(skillDir, "SKILL.md"), "utf8");
    expect(parseFrontmatter(raw)).toEqual({ name: "existing" });
  });

  it("AC3b: overwrites SKILL.md when it already exists and user confirms", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "confirm-overwrite-skill");

    // Create target dir with an existing SKILL.md
    await fs.promises.mkdir(skillDir, { recursive: true });
    await fs.promises.writeFile(path.join(skillDir, "SKILL.md"), "---\nname: existing\n---\n");

    // Simulate user answering 'y'
    const mockRl = {
      question: vi.fn((_prompt: string, cb: (answer: string) => void) => cb("y")),
      close: vi.fn(),
    };
    vi.spyOn(readline, "createInterface").mockReturnValue(mockRl as unknown as readline.Interface);

    await runInit(["init", skillDir]);

    // SKILL.md should have been overwritten with the template
    const raw = await fs.promises.readFile(path.join(skillDir, "SKILL.md"), "utf8");
    const manifest = parseFrontmatter(raw) as Record<string, unknown>;
    expect((manifest.metadata as Record<string, unknown>).version).toBe("0.1.0");

    // skills.local should NOT be created when overwriting an existing skill
    await expect(fs.promises.access(path.join(skillDir, "skills.local"))).rejects.toThrow();
  });

  it("AC3c: --force overwrites existing SKILL.md without prompting", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "force-overwrite-skill");

    // Create target dir with an existing SKILL.md
    await fs.promises.mkdir(skillDir, { recursive: true });
    await fs.promises.writeFile(path.join(skillDir, "SKILL.md"), "---\nname: existing\n---\n");

    const createInterfaceSpy = vi.spyOn(readline, "createInterface");

    await runInit(["init", skillDir, "--force"]);

    // No prompt should have been shown
    expect(createInterfaceSpy).not.toHaveBeenCalled();

    // SKILL.md should have been overwritten with the template
    const raw = await fs.promises.readFile(path.join(skillDir, "SKILL.md"), "utf8");
    const manifest = parseFrontmatter(raw) as Record<string, unknown>;
    expect((manifest.metadata as Record<string, unknown>).version).toBe("0.1.0");

    // skills.local should NOT be created when overwriting an existing skill
    await expect(fs.promises.access(path.join(skillDir, "skills.local"))).rejects.toThrow();
  });

  it("AC3d: no prompt when SKILL.md does not exist (even if directory has other files)", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "dir-with-other-files");

    // Create target dir with other files but no SKILL.md
    await fs.promises.mkdir(skillDir, { recursive: true });
    await fs.promises.writeFile(path.join(skillDir, "README.md"), "# My Skill");

    const createInterfaceSpy = vi.spyOn(readline, "createInterface");

    await runInit(["init", skillDir]);

    // No prompt should have been shown
    expect(createInterfaceSpy).not.toHaveBeenCalled();

    // SKILL.md should have been created
    await expect(fs.promises.access(path.join(skillDir, "SKILL.md"))).resolves.toBeUndefined();
  });

  it("AC1c: does not create skills.local/ or README.md", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "my-new-skill-minimal");

    await runInit(["init", skillDir]);

    await expect(fs.promises.access(path.join(skillDir, "skills.local"))).rejects.toThrow();
    await expect(fs.promises.access(path.join(skillDir, "README.md"))).rejects.toThrow();
  });
});
