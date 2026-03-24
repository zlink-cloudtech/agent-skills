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
  },
  null,
  2,
);

const SKILL_MD_TEMPLATE = `---
name: <author>/<skill-name>
description: TODO: complete description of what this skill does and when to use it.
---

# Skill Name

## Overview

TODO: 1-2 sentences explaining what this skill enables.

## Usage

TODO: describe how to use this skill.
`;

async function dirIsNonEmpty(dir: string): Promise<boolean> {
  try {
    const entries = await fs.promises.readdir(dir);
    return entries.length > 0;
  } catch {
    return false;
  }
}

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
    .description('Scaffold a new skill directory with skill.json and SKILL.md')
    .action(async (dir: string) => {
      const targetDir = path.resolve(dir);

      if (await dirIsNonEmpty(targetDir)) {
        const ok = await confirm(
          `Directory "${targetDir}" is not empty. Overwrite existing files? (y/N) `,
        );
        if (!ok) {
          console.log('Aborted — no files were written.');
          return;
        }
      }

      await fs.promises.mkdir(targetDir, { recursive: true });

      const skillJsonPath = path.join(targetDir, 'skill.json');
      const skillMdPath = path.join(targetDir, 'SKILL.md');

      await fs.promises.writeFile(skillJsonPath, SKILL_JSON_TEMPLATE + '\n', 'utf8');
      await fs.promises.writeFile(skillMdPath, SKILL_MD_TEMPLATE, 'utf8');

      console.log(`Created ${skillJsonPath}`);
      console.log(`Created ${skillMdPath}`);
    });
}
