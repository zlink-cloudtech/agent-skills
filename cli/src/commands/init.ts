import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Command } from "commander";

const README_TEMPLATE = `# My Skills Project

This project uses [skillkit](https://github.com/zlink-cloudtech/agent-skills) to manage AI agent skills.

## Project-local skills

Project-local skills live in \`skills.local/\` and are only used within this project.
They are not published to the registry.

To add a project-local skill, run:

\`\`\`bash
skillkit add local:<name>
\`\`\`

Local skills are installed from \`skills.local/<name>/\` and tracked in \`.skillkit-meta.json\`.
`;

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
        const ok = await confirm(`"${skillJsonPath}" already exists. Overwrite? (y/N) `);
        if (!ok) {
          console.log("Aborted.");
          return;
        }
      }

      await fs.promises.mkdir(targetDir, { recursive: true });

      await fs.promises.writeFile(skillJsonPath, SKILL_JSON_TEMPLATE + "\n", "utf8");

      // Create skills.local/.gitkeep for project-local skills
      const skillsLocalDir = path.join(targetDir, "skills.local");
      await fs.promises.mkdir(skillsLocalDir, { recursive: true });
      await fs.promises.writeFile(path.join(skillsLocalDir, ".gitkeep"), "", "utf8");

      // Create README.md if it doesn't exist
      const readmePath = path.join(targetDir, "README.md");
      try {
        await fs.promises.access(readmePath);
      } catch {
        await fs.promises.writeFile(readmePath, README_TEMPLATE, "utf8");
      }

      console.log(`Initialized skill in ${targetDir}`);
    });
}
