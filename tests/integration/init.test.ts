import path from "node:path";
import fs from "node:fs";
import readline from "node:readline";
import { describe, it, expect, vi, afterEach } from "vitest";
import { Command } from "commander";
import { registerInit } from "../../cli/src/commands/init.js";
import { useTempDir } from "../helpers/fixtures.js";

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

  it("AC1: creates directory with skill.json when target does not exist", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "my-new-skill");

    await runInit(["init", skillDir]);

    await expect(fs.promises.access(path.join(skillDir, "skill.json"))).resolves.toBeUndefined();
  });

  it("AC1b: does not create SKILL.md", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "my-new-skill-no-md");

    await runInit(["init", skillDir]);

    await expect(fs.promises.access(path.join(skillDir, "SKILL.md"))).rejects.toThrow();
  });

  it("AC2: skill.json contains required placeholder fields with version 0.1.0", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "my-skill");

    await runInit(["init", skillDir]);

    const raw = await fs.promises.readFile(path.join(skillDir, "skill.json"), "utf8");
    const manifest = JSON.parse(raw) as Record<string, unknown>;

    expect(manifest).toHaveProperty("name");
    expect(typeof manifest.name).toBe("string");
    expect(manifest.version).toBe("0.1.0");
    expect(manifest).toHaveProperty("description");
    expect(manifest).toHaveProperty("author");
    expect(manifest.tags).toEqual([]);
    expect(manifest.license).toBe("MIT");
  });

  it("AC4: skill.json scaffolded by init has draft: true", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "draft-skill");

    await runInit(["init", skillDir]);

    const raw = await fs.promises.readFile(path.join(skillDir, "skill.json"), "utf8");
    const manifest = JSON.parse(raw) as Record<string, unknown>;

    expect(manifest.draft).toBe(true);
  });

  it("AC3: prompts for confirmation when skill.json already exists and user declines (default)", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "existing-skill");

    // Create target dir with an existing skill.json
    await fs.promises.mkdir(skillDir, { recursive: true });
    await fs.promises.writeFile(path.join(skillDir, "skill.json"), '{"name":"existing"}');

    // Simulate user answering '' (default - no overwrite)
    const mockRl = {
      question: vi.fn((_prompt: string, cb: (answer: string) => void) => cb("")),
      close: vi.fn(),
    };
    vi.spyOn(readline, "createInterface").mockReturnValue(mockRl as unknown as readline.Interface);

    await runInit(["init", skillDir]);

    // skill.json should NOT have been overwritten (user declined)
    const raw = await fs.promises.readFile(path.join(skillDir, "skill.json"), "utf8");
    expect(JSON.parse(raw)).toEqual({ name: "existing" });
  });

  it("AC3b: overwrites skill.json when skill.json exists and user confirms", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "confirm-overwrite-skill");

    // Create target dir with an existing skill.json
    await fs.promises.mkdir(skillDir, { recursive: true });
    await fs.promises.writeFile(path.join(skillDir, "skill.json"), '{"name":"existing"}');

    // Simulate user answering 'y'
    const mockRl = {
      question: vi.fn((_prompt: string, cb: (answer: string) => void) => cb("y")),
      close: vi.fn(),
    };
    vi.spyOn(readline, "createInterface").mockReturnValue(mockRl as unknown as readline.Interface);

    await runInit(["init", skillDir]);

    // skill.json should have been overwritten with the template
    const raw = await fs.promises.readFile(path.join(skillDir, "skill.json"), "utf8");
    const manifest = JSON.parse(raw) as Record<string, unknown>;
    expect(manifest.version).toBe("0.1.0");
  });

  it("AC3c: --force overwrites existing skill.json without prompting", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "force-overwrite-skill");

    // Create target dir with an existing skill.json
    await fs.promises.mkdir(skillDir, { recursive: true });
    await fs.promises.writeFile(path.join(skillDir, "skill.json"), '{"name":"existing"}');

    const createInterfaceSpy = vi.spyOn(readline, "createInterface");

    await runInit(["init", skillDir, "--force"]);

    // No prompt should have been shown
    expect(createInterfaceSpy).not.toHaveBeenCalled();

    // skill.json should have been overwritten with the template
    const raw = await fs.promises.readFile(path.join(skillDir, "skill.json"), "utf8");
    const manifest = JSON.parse(raw) as Record<string, unknown>;
    expect(manifest.version).toBe("0.1.0");
  });

  it("AC3d: no prompt when skill.json does not exist (even if directory has other files)", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "dir-with-other-files");

    // Create target dir with other files but no skill.json
    await fs.promises.mkdir(skillDir, { recursive: true });
    await fs.promises.writeFile(path.join(skillDir, "SKILL.md"), "# My Skill");

    const createInterfaceSpy = vi.spyOn(readline, "createInterface");

    await runInit(["init", skillDir]);

    // No prompt should have been shown
    expect(createInterfaceSpy).not.toHaveBeenCalled();

    // skill.json should have been created
    await expect(fs.promises.access(path.join(skillDir, "skill.json"))).resolves.toBeUndefined();
  });

  it("T032-AC1: scaffolded project contains skills.local/.gitkeep", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "my-skill-with-local");

    await runInit(["init", skillDir]);

    await expect(
      fs.promises.access(path.join(skillDir, "skills.local", ".gitkeep")),
    ).resolves.toBeUndefined();
  });

  it("T032-AC2: scaffolded README.md contains 'Project-local skills' section", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "my-skill-with-readme");

    await runInit(["init", skillDir]);

    const readme = await fs.promises.readFile(path.join(skillDir, "README.md"), "utf8");
    expect(readme).toMatch(/Project-local skills/i);
    expect(readme).toMatch(/skillkit add local:/i);
  });
});
