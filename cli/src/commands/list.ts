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

        const nameW = Math.max(4, ...skills.map((s) => s.name.length));
        const verW = Math.max(7, ...skills.map((s) => s.latestVersion.length));
        const dlHeader = "DOWNLOADS";

        const header =
          "NAME".padEnd(nameW) + "  " + "VERSION".padEnd(verW) + "  " + dlHeader;
        const divider = "-".repeat(header.length);

        process.stdout.write(header + "\n");
        process.stdout.write(divider + "\n");

        for (const skill of skills) {
          const dl = skill.downloads != null ? String(skill.downloads) : "—";
          const row =
            skill.name.padEnd(nameW) + "  " + skill.latestVersion.padEnd(verW) + "  " + dl;
          process.stdout.write(row + "\n");
        }
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
