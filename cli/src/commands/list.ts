import chalk from "chalk";
import type { Command } from "commander";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";

/** skillkit list [--search <term>] */
export function registerList(program: Command): void {
  program
    .command("list")
    .description("List available skills in the registry")
    .option("--search <term>", "filter by name or tag")
    .action(async (opts: { search?: string }) => {
      try {
        const config = await readConfig();
        const client = new RegistryClient(config.registry, config.token || undefined);
        const skills = await client.listSkills(opts.search);

        if (skills.length === 0) {
          console.log("No skills found");
          return;
        }

        for (const skill of skills) {
          const dl = chalk.gray(`↓${skill.downloads ?? "—"}`);
          console.log(
            `${chalk.bold(skill.name)}  ${chalk.cyan(skill.latestVersion)}  ${skill.description}  ${dl}`,
          );
        }
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
