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
    .description("Scaffold a new skill directory with skill.json")
    .option("--force", "overwrite existing skill.json without prompting")
    .action(async (dir: string, opts: { force?: boolean }) => {
      const targetDir = path.resolve(dir);
      const skillJsonPath = path.join(targetDir, "skill.json");

      // Check if skill.json already exists before creating the directory
      let skillJsonExists = false;
      try {
        await fs.promises.access(skillJsonPath);
        skillJsonExists = true;
      } catch {
        // skill.json does not exist yet
      }

      if (skillJsonExists && !opts.force) {
        const ok = await confirm(
          `"${skillJsonPath}" already exists. Overwrite? (y/N) `,
        );
        if (!ok) {
          console.log("Aborted.");
          return;
        }
      }

      await fs.promises.mkdir(targetDir, { recursive: true });

      await fs.promises.writeFile(skillJsonPath, SKILL_JSON_TEMPLATE + "\n", "utf8");
      console.log(`Initialized skill in ${targetDir}`);
    });
}
