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

/**
 * Detects the preferred package manager for the global install.
 * Returns "pnpm" when pnpm is available on PATH, otherwise "npm".
 */
export function detectPackageManager(): "pnpm" | "npm" {
  try {
    execSync("pnpm --version", { stdio: "pipe" });
    return "pnpm";
  } catch {
    return "npm";
  }
}

/**
 * Builds the global-install command for the given package manager and version.
 */
export function buildInstallCommand(
  packageManager: "pnpm" | "npm",
  version: string,
): string {
  const pkg = `@zlink-cloudtech/skillkit@${version}`;
  return packageManager === "pnpm"
    ? `pnpm add -g ${pkg}`
    : `npm install -g ${pkg}`;
}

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

        const pm = detectPackageManager();
        const installCmd = buildInstallCommand(pm, latest);

        process.stdout.write(
          `Installing ${chalk.bold(`@zlink-cloudtech/skillkit@${latest}`)} via ${chalk.bold(pm)}…\n`,
        );

        execSync(installCmd, { stdio: "inherit" });

        process.stdout.write(
          `${chalk.green("✓")} Successfully updated to ${chalk.cyan(latest)}\n`,
        );
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
