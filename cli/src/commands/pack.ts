import path from "node:path";
import type { Command } from "commander";
import { packSkill } from "../lib/packager.js";
import { readSkillManifest } from "../lib/skill-frontmatter.js";

export function registerPack(program: Command): void {
  program
    .command("pack <dir>")
    .description("Package a skill directory into a .skill archive")
    .option("-o, --out <path>", "Write package to an explicit path")
    .action(async (dir: string, options: { out?: string }) => {
      try {
        const manifest = await readSkillManifest(dir);
        const namespace = manifest.organization ?? manifest.author;
        const defaultOut = path.join(
          process.cwd(),
          `${namespace}-${manifest.name}-${manifest.version}.skill`,
        );
        const packagePath = await packSkill(dir, {
          outFile: options.out ? path.resolve(options.out) : defaultOut,
          extension: ".skill",
        });
        process.stdout.write(`Created package ${packagePath}\n`);
      } catch (err) {
        process.stderr.write(
          `Error: cannot package skill from ${dir}: ${(err as Error).message}\n`,
        );
        process.exitCode = 1;
      }
    });
}
