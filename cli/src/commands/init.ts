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

const README_TEMPLATE = `# Skill Project

This project contains skills for AI agents.

## Usage

Install a skill using [skillkit](https://github.com/zlink-cloudtech/agent-skills):

\`\`\`bash
skillkit download <author>/<skill-name>
\`\`\`

## Project-local skills

You can store project-specific skills in the \`skills.local/\` directory.
These are not published to the registry and are only available within this project.

\`\`\`bash
# Add a local skill reference to .skillkit.yaml
skillkit add local:<skill-name>

# Install all skills defined in .skillkit.yaml
skillkit sync
\`\`\`
`;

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
      const readmePath = path.join(targetDir, "README.md");
      const localSkillsDir = path.join(targetDir, "skills.local");
      const gitkeepPath = path.join(localSkillsDir, ".gitkeep");

      await fs.promises.writeFile(skillJsonPath, SKILL_JSON_TEMPLATE + "\n", "utf8");
      await fs.promises.writeFile(skillMdPath, SKILL_MD_TEMPLATE, "utf8");
      await fs.promises.writeFile(readmePath, README_TEMPLATE, "utf8");
      await fs.promises.mkdir(localSkillsDir, { recursive: true });
      await fs.promises.writeFile(gitkeepPath, "", "utf8");
      console.log(`Initialized skill in ${targetDir}`);
    });
}
