import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Command } from "commander";

const SKILL_JSON_TEMPLATE = JSON.stringify(
  {
    name: "<author>/<skill-name>",
    version: "0.1.0",
    description: "TODO: describe what this skill does",
    author: "<author>",
    tags: [],
    license: "MIT",
    draft: true,
  },
  null,
  2,
);

const SKILL_MD_TEMPLATE = `---
name: <skill-name>
description: TODO: describe what this skill does
---

# Skill Name

TODO: describe this skill in detail.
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
  program
    .command("init <dir>")
    .description("Scaffold a new skill directory with skill.json and SKILL.md")
    .action(async (dir: string) => {
      const targetDir = path.resolve(dir);

      // Check if directory exists and is non-empty before creating it
      let dirNonEmpty = false;
      try {
        const entries = await fs.promises.readdir(targetDir);
        dirNonEmpty = entries.length > 0;
      } catch {
        // directory does not exist yet
      }

      if (dirNonEmpty) {
        const ok = await confirm(
          `"${targetDir}" already exists and is non-empty. Initialize anyway? (y/N) `,
        );
        if (!ok) {
          console.log("Aborted.");
          return;
        }
      }

      await fs.promises.mkdir(targetDir, { recursive: true });

      const skillJsonPath = path.join(targetDir, "skill.json");
      const skillMdPath = path.join(targetDir, "SKILL.md");

      await fs.promises.writeFile(skillJsonPath, SKILL_JSON_TEMPLATE + "\n", "utf8");
      await fs.promises.writeFile(skillMdPath, SKILL_MD_TEMPLATE, "utf8");
      console.log(`Initialized skill in ${targetDir}`);
    });
}
