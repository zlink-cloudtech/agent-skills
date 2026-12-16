import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { packSkill } from "../lib/packager.js";
import { readSkillManifest } from "../lib/skill-frontmatter.js";
import { addOutputFormatOption, Output } from "../lib/output.js";

export function registerPack(program: Command): void {
  const command = program
    .command("pack <dir>")
    .description("Package a skill directory into a .skill archive")
    .option("-o, --out <path>", "Write package to an explicit path");
  addOutputFormatOption(command);

  command.action(async (dir: string, options: { out?: string }, cmd: Command) => {
    const out = new Output(cmd, "pack");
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
      if (out.isJson) {
        const stat = await fs.promises.stat(packagePath);
        out.emit({
          path: packagePath,
          name: manifest.name,
          namespace,
          version: manifest.version,
          sizeBytes: stat.size,
        });
      } else {
        process.stdout.write(`Created package ${packagePath}\n`);
      }
    } catch (err) {
      out.fail(`Error: cannot package skill from ${dir}: ${(err as Error).message}`);
    }
  });
}
