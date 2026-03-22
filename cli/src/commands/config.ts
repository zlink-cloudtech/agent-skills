import type { Command } from 'commander';
import { writeConfig, CONFIG_PATH } from '../lib/config-file.js';

/** skillkit config set-token <token> | set-registry <url> */
export function registerConfig(program: Command): void {
  const config = program
    .command('config')
    .description('Manage CLI configuration');

  config
    .command('set-token <token>')
    .description('Save auth token to ~/.skillkitrc.json (mode 600)')
    .action(async (token: string) => {
      try {
        await writeConfig({ token });
        console.log(`Token saved to ${CONFIG_PATH}`);
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });

  config
    .command('set-registry <url>')
    .description('Save custom registry URL to ~/.skillkitrc.json')
    .action(async (url: string) => {
      try {
        await writeConfig({ registry: url });
        console.log(`Registry URL saved to ${CONFIG_PATH}`);
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
