import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import type { Command } from 'commander';
import { packSkill } from '../lib/packager.js';
import { readConfig } from '../lib/config-file.js';
import { RegistryClient } from '../lib/registry-client.js';
import type { SkillManifest } from '../../../backend/src/types/skill.js';

/** skillkit upload <dir> */
export function registerUpload(program: Command): void {
  program
    .command('upload <dir>')
    .description('Package and publish a skill to the registry')
    .option('--no-auth', 'Skip auth token requirement (dev only)')
    .action(async (dir: string, options: { auth?: boolean }) => {
      let tarballPath: string | null = null;
      try {
        const config = await readConfig();

        if (options.auth !== false && !config.token) {
          process.stderr.write(
            "Error: no token configured. Run 'skillkit config set-token <token>' first.\n" +
            'Or use --no-auth flag for development (not recommended for production).\n',
          );
          process.exitCode = 1;
          return;
        }

        // Read and validate skill.json name format before packing
        const manifestPath = path.resolve(dir, 'skill.json');
        let manifest: SkillManifest;
        try {
          const content = await fs.promises.readFile(manifestPath, 'utf8');
          manifest = JSON.parse(content) as SkillManifest;
        } catch {
          process.stderr.write(`Error: cannot read skill.json in ${dir}\n`);
          process.exitCode = 1;
          return;
        }

        const NAME_REGEX = /^[a-z0-9_-]+\/[a-z0-9_-]+$/;
        if (!NAME_REGEX.test(manifest.name)) {
          process.stderr.write(
            `Error: skill.json name "${manifest.name}" must match ^[a-z0-9_-]+/[a-z0-9_-]+$\n`,
          );
          process.exitCode = 1;
          return;
        }

        // Draft guard: prompt user to promote before publishing
        if (manifest.draft === true) {
          const proceed = await new Promise<boolean>((resolve) => {
            const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
            rl.question(
              '⚠  This skill is marked as draft. Publish as a formal release? (y/N) ',
              (answer) => {
                rl.close();
                resolve(answer.toLowerCase() === 'y');
              },
            );
          });
          if (!proceed) {
            process.stdout.write(
              'Aborted — set draft: false in skill.json before publishing.\n',
            );
            return;
          }
          manifest.draft = false;
          await fs.promises.writeFile(
            manifestPath,
            JSON.stringify(manifest, null, 2) + '\n',
            'utf8',
          );
        }

        tarballPath = await packSkill(dir);
        const client = new RegistryClient(
          config.registry,
          options.auth === false ? '' : config.token,
        );
        const result = await client.uploadSkill(tarballPath);
        process.stdout.write(
          `✓ Published ${result.name}@${result.version} (sha256: ${result.sha256.slice(0, 16)}...)\n`,
        );
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      } finally {
        if (tarballPath) {
          await fs.promises.unlink(tarballPath).catch(() => {});
        }
      }
    });
}
