import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import type { Command } from 'commander';

const SKILL_JSON_TEMPLATE = JSON.stringify(
  {
    name: '<author>/<skill-name>',
    version: '0.1.0',
    description: 'TODO: describe what this skill does',
    author: '<author>',
    tags: [],
    license: 'MIT',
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
      resolve(answer.toLowerCase() === 'y');
    });
  });
}

/** skillkit init <dir> */
export function registerInit(program: Command): void {
  program
    .command('init <dir>')
    .description('Scaffold a new skill directory with skill.json')
    .action(async (dir: string) => {
      const targetDir = path.resolve(dir);
      await fs.promises.mkdir(targetDir, { recursive: true });

      const skillJsonPath = path.join(targetDir, 'skill.json');

      let exists = false;
      try {
        await fs.promises.access(skillJsonPath);
        exists = true;
      } catch {
        // file does not exist
      }

      if (exists) {
        const ok = await confirm(
          `"${skillJsonPath}" already exists. Overwrite? (y/N) `,
        );
        if (!ok) {
          console.log('Aborted — skill.json was not changed.');
          return;
        }
      }

      await fs.promises.writeFile(skillJsonPath, SKILL_JSON_TEMPLATE + '\n', 'utf8');
      console.log(exists ? `Updated ${skillJsonPath}` : `Created ${skillJsonPath}`);
    });
}
