import { execSync } from "node:child_process";
import type { Command } from "commander";
import chalk from "chalk";
import { readConfig } from "../lib/config-file.js";
import {
  fetchLatestVersion,
  getCurrentVersion,
  isNewerVersion,
} from "../lib/update-notifier.js";
import { DEFAULT_UPDATE_PROTOCOL } from "../lib/update-checker-plugin.js";

/** skillkit update */
export function registerUpdate(program: Command): void {
  program
    .command("update")
    .description("Upgrade skillkit to the latest version")
    .action(async () => {
      try {
        const current = getCurrentVersion();
        process.stdout.write(`Current version: ${chalk.dim(current)}\n`);
        process.stdout.write("Checking for updates…\n");

        const config = await readConfig();
        const resolvedProtocol = config.updateProtocol || DEFAULT_UPDATE_PROTOCOL;
        const { version: latest } = await fetchLatestVersion(
          config.releaseToken,
          resolvedProtocol,
        );

        if (!latest) {
          process.stderr.write("Error: could not determine the latest version.\n");
          process.exitCode = 1;
          return;
        }

        if (!isNewerVersion(current, latest)) {
          process.stdout.write(
            `${chalk.green("✓")} Already up to date (${chalk.cyan(current)})\n`,
          );
          return;
        }

        process.stdout.write(
          `${chalk.yellow("⚡ Update available!")} ${chalk.dim(current)} → ${chalk.cyan(latest)}\n`,
        );
        process.stdout.write(
          `Installing ${chalk.bold(`@zlink-cloudtech/skillkit@${latest}`)}…\n`,
        );

        execSync(`npm install -g @zlink-cloudtech/skillkit@${latest}`, { stdio: "inherit" });

        process.stdout.write(
          `${chalk.green("✓")} Successfully updated to ${chalk.cyan(latest)}\n`,
        );
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
