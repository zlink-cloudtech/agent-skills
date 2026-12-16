import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Command } from "commander";
import { addOutputFormatOption, Output } from "../lib/output.js";

const SKILL_MD_TEMPLATE = `---
name: "<skill-name>"
description: "TODO: describe what this skill does"
license: "MIT"
metadata:
  organization: "<organization>"
  author: "<author>"
  version: "0.1.0"
  homepage: "https://example.com"
  tags: []
  draft: true
---

# Skill Name

TODO: describe what this skill does and how to use it.

`;

async function confirm(prompt: string): Promise<boolean> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer.toLowerCase() === "y");
    });
  });
}

/** skillkit init <dir> */
export function registerInit(program: Command): void {
  const command = program
    .command("init <dir>")
    .description("Scaffold a new skill directory with SKILL.md")
    .option("--force", "overwrite existing SKILL.md without prompting");
  addOutputFormatOption(command);

  command.action(async (dir: string, opts: { force?: boolean }, cmd: Command) => {
    const out = new Output(cmd, "init");
    const targetDir = path.resolve(dir);
    const skillMdPath = path.join(targetDir, "SKILL.md");

    // Check if SKILL.md already exists before creating the directory
    let skillMdExists = false;
    try {
      await fs.promises.access(skillMdPath);
      skillMdExists = true;
    } catch {
      // SKILL.md does not exist yet
    }

    if (skillMdExists && !opts.force) {
      if (out.isJson) {
        out.fail(
          `Error: "${skillMdPath}" already exists — pass --force to overwrite (interactive prompt is disabled with --output-format json)`,
          { code: "file_exists" },
        );
        return;
      }
      const ok = await confirm(`"${skillMdPath}" already exists. Overwrite? (y/N) `);
      if (!ok) {
        console.log("Aborted.");
        return;
      }
    }

    try {
      await fs.promises.mkdir(targetDir, { recursive: true });
      await fs.promises.writeFile(skillMdPath, SKILL_MD_TEMPLATE, "utf8");
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
      return;
    }

    if (out.isJson) {
      out.emit({
        path: targetDir,
        skillMd: skillMdPath,
        created: true,
        overwritten: skillMdExists,
      });
    } else {
      console.log(`Initialized skill in ${targetDir}`);
    }
  });
}
